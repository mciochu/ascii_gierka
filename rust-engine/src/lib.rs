#![recursion_limit = "256"]
use serde_json::{json, Map, Value};
use std::alloc::{alloc_zeroed, dealloc as heap_dealloc, Layout};
use std::ptr;

const MONTH_LENGTH: f64 = 30.0;
const MIN_SPEED: f64 = 20.0;
const MAX_SPEED: f64 = 90.0;
const CAMPFIRE_X: f64 = 1228.0;
const CAMPFIRE_Y: f64 = 1015.0;
const IDLE_LIMIT: usize = 24;
const EPSILON: f64 = 0.000001;
const FOOD_EPSILON: f64 = 0.0001;

fn number(value: &Value, fallback: f64) -> f64 {
    value.as_f64().filter(|v| v.is_finite()).unwrap_or(fallback)
}
fn n(value: &Value, key: &str, fallback: f64) -> f64 {
    value
        .get(key)
        .map(|v| number(v, fallback))
        .unwrap_or(fallback)
}
fn s<'a>(value: &'a Value, key: &str, fallback: &'a str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or(fallback)
}
fn b(value: &Value, key: &str, fallback: bool) -> bool {
    value.get(key).and_then(Value::as_bool).unwrap_or(fallback)
}
fn set_n(value: &mut Value, key: &str, next: f64) {
    value[key] = json!(if next.is_finite() { next } else { 0.0 });
}
fn set_u(value: &mut Value, key: &str, next: usize) {
    value[key] = json!(next);
}
fn remove(value: &mut Value, key: &str) {
    if let Some(object) = value.as_object_mut() {
        object.remove(key);
    }
}
fn ids(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}
fn idle_count(state: &Value) -> usize {
    state
        .get("villagers")
        .and_then(Value::as_array)
        .map(|vs| vs.iter().filter(|v| s(v, "status", "") == "idle").count())
        .unwrap_or(0)
}

fn campfire_position(index: usize) -> (f64, f64) {
    let i = index as f64;
    let angle = i * 2.399963229728653;
    let radius = 24.0 + i.sqrt() * 15.0;
    (
        CAMPFIRE_X + angle.cos() * radius,
        CAMPFIRE_Y + angle.sin() * radius,
    )
}
fn make_villager(id: String, index: usize) -> Value {
    let (x, y) = campfire_position(index);
    json!({"id":id,"x":x,"y":y,"status":"idle","role":"laborer","movementQueue":[],"blessedUntil":0})
}

fn resource_storage(resource: &str) -> &'static str {
    match resource {
        "cows" | "apples" | "cheese" | "meat" | "bread" => "granary",
        "bow" | "crossbow" | "spear" | "pike" | "mace" | "sword" | "leatherArmor"
        | "plateArmor" => "armory",
        _ => "stockpile",
    }
}
fn stack_size(storage: &Value, resource: &str) -> f64 {
    if n(storage, "layoutVersion", 0.0) == 2.0 {
        return match resource { "wood" | "stone" | "iron" => 48.0, "wheat" | "flour" => 32.0, "hops" | "beer" | "pitch" => 16.0, _ => 1.0 };
    }
    match resource {
        "pitch" | "beer" | "cows" | "bow" | "crossbow" | "spear" | "pike" | "mace" | "sword"
        | "leatherArmor" | "plateArmor" => 5.0,
        _ => 10.0,
    }
}
fn inventory_amount(storage: &Value, resource: &str) -> f64 {
    n(&storage["inventory"], resource, 0.0)
}
fn reservations<'a>(storage: &'a Value, direction: &'static str) -> impl Iterator<Item = &'a Value> {
    storage["reservations"].as_object().into_iter()
        .flat_map(|entries| entries.values())
        .filter(move |entry| s(entry, "direction", "") == direction)
        .flat_map(|entry| entry["items"].as_array().into_iter().flatten())
}
fn available_resource(storage: &Value, resource: &str) -> f64 {
    let reserved: f64 = reservations(storage, "input")
        .filter(|item| s(item, "resource", "") == resource)
        .map(|item| n(item, "amount", 0.0))
        .sum();
    (inventory_amount(storage, resource) - reserved).max(0.0)
}
fn committed_slots(storage: &Value) -> f64 {
    let mut amounts = std::collections::BTreeMap::new();
    for (resource, amount) in storage["inventory"].as_object().into_iter().flatten() {
        amounts.insert(resource.as_str(), number(amount, 0.0));
    }
    for item in reservations(storage, "output") {
        *amounts.entry(s(item, "resource", "")).or_default() += n(item, "amount", 0.0);
    }
    if n(storage, "layoutVersion", 0.0) == 2.0 && s(storage, "type", "") != "stockpile" { return amounts.values().sum(); }
    amounts.into_iter().map(|(resource, amount)| (amount / stack_size(storage, resource)).ceil()).sum()
}
fn committed_amount(storage: &Value, resource: &str) -> f64 {
    let reserved: f64 = reservations(storage, "output")
        .filter(|item| s(item, "resource", "") == resource)
        .map(|item| n(item, "amount", 0.0))
        .sum();
    inventory_amount(storage, resource) + reserved
}
fn can_store(storage: &Value, resource: &str, amount: f64) -> bool {
    if s(storage, "type", "") != resource_storage(resource) || !amount.is_finite() || amount < 0.0 {
        return false;
    }
    if n(storage, "layoutVersion", 0.0) == 2.0 && s(storage, "type", "") != "stockpile" { return committed_slots(storage)+amount<=n(storage,"capacitySlots",0.0)+EPSILON; }
    let current = committed_amount(storage, resource);
    let stack = stack_size(storage, resource);
    let before = committed_slots(storage);
    let after = before
        - (if current > 0.0 {
            (current / stack).ceil()
        } else {
            0.0
        })
        + ((current + amount) / stack).ceil();
    after <= n(storage, "capacitySlots", 0.0)
}
fn deposit(storage: &mut Value, resource: &str, amount: f64) -> f64 {
    if s(storage, "type", "") != resource_storage(resource) || !amount.is_finite() || amount <= 0.0
    {
        return 0.0;
    }
    let current = inventory_amount(storage, resource);
    let stack = stack_size(storage, resource);
    let mut accepted = amount;
    if n(storage, "layoutVersion", 0.0) == 2.0 && s(storage, "type", "") != "stockpile" { accepted=amount.min((n(storage,"capacitySlots",0.0)-committed_slots(storage)).max(0.0)); }
    else if !can_store(storage, resource, amount) {
        let committed = committed_amount(storage, resource);
        let current_slots = (committed / stack).ceil();
        let free = (n(storage, "capacitySlots", 0.0) - (committed_slots(storage) - current_slots)).max(0.0);
        accepted = amount.min((free * stack - committed).max(0.0));
    }
    if accepted > 0.0 {
        if storage
            .get("inventory")
            .and_then(Value::as_object)
            .is_none()
        {
            storage["inventory"] = Value::Object(Map::new());
        }
        storage["inventory"][resource] = json!(current + accepted);
    }
    accepted
}
fn withdraw(storage: &mut Value, resource: &str, amount: f64) -> f64 {
    if s(storage, "type", "") != resource_storage(resource) || !amount.is_finite() || amount <= 0.0
    {
        return 0.0;
    }
    let current = inventory_amount(storage, resource);
    let taken = available_resource(storage, resource).min(amount);
    if taken <= 0.0 {
        return 0.0;
    }
    let remaining = current - taken;
    if remaining <= EPSILON {
        if let Some(inv) = storage.get_mut("inventory").and_then(Value::as_object_mut) {
            inv.remove(resource);
        }
    } else {
        storage["inventory"][resource] = json!(remaining);
    }
    taken
}
fn total_resource(state: &Value, resource: &str) -> f64 {
    state
        .get("logistics")
        .and_then(|v| v.get("storages"))
        .and_then(Value::as_array)
        .map(|stores| {
            stores
                .iter()
                .map(|store| {
                    if s(store, "type", "") == resource_storage(resource) {
                        store
                            .get("inventory")
                            .and_then(|v| v.get(resource))
                            .map(|v| number(v, 0.0))
                            .unwrap_or(0.0)
                    } else {
                        0.0
                    }
                })
                .sum()
        })
        .unwrap_or(0.0)
}
fn food_total(state: &Value) -> f64 {
    ["apples", "cheese", "meat", "bread"]
        .iter()
        .map(|r| total_resource(state, r))
        .sum()
}
fn food_enabled(state: &Value, resource: &str) -> bool {
    !state["logistics"]["foodDisabled"].as_array().is_some_and(|items| items.iter().any(|r| r.as_str()==Some(resource)))
}
fn food_types(state: &Value) -> usize {
    ["apples", "cheese", "meat", "bread"]
        .iter()
        .filter(|r| food_enabled(state,r) && total_resource(state, r) > 0.0)
        .count()
}
fn sync_resources(state: &mut Value) {
    let food = food_total(state);
    let types = food_types(state);
    let wood = total_resource(state, "wood");
    let stone = total_resource(state, "stone");
    let beer = total_resource(state, "beer");
    set_n(state, "food", food);
    set_u(state, "foodTypes", types);
    set_n(state, "wood", wood);
    set_n(state, "stone", stone);
    set_n(state, "beerBarrels", beer);
}
fn spend_resource(state: &mut Value, resource: &str, amount: f64) -> bool {
    let available: f64 = state["logistics"]["storages"].as_array().into_iter().flatten()
        .filter(|store| s(store, "type", "") == resource_storage(resource))
        .map(|store| available_resource(store, resource))
        .sum();
    if !amount.is_finite() || amount < 0.0 || available + EPSILON < amount {
        return false;
    }
    let mut remaining = amount;
    if let Some(stores) = state
        .get_mut("logistics")
        .and_then(|v| v.get_mut("storages"))
        .and_then(Value::as_array_mut)
    {
        for store in stores.iter_mut() {
            if s(store, "type", "") != resource_storage(resource) {
                continue;
            }
            remaining -= withdraw(store, resource, remaining);
            if remaining <= EPSILON {
                break;
            }
        }
    }
    sync_resources(state);
    remaining <= EPSILON
}
fn consume_food(state: &mut Value, amount: f64) -> f64 {
    let mut remaining = amount.max(0.0);
    let mut consumed = 0.0;
    'food: for resource in ["bread", "cheese", "meat", "apples"] {
        if !food_enabled(state,resource) { continue; }
        if let Some(stores) = state
            .get_mut("logistics")
            .and_then(|v| v.get_mut("storages"))
            .and_then(Value::as_array_mut)
        {
            for store in stores.iter_mut() {
                if s(store, "type", "") != "granary" {
                    continue;
                }
                let taken = withdraw(store, resource, remaining);
                consumed += taken;
                remaining -= taken;
                if remaining <= EPSILON {
                    break 'food;
                }
            }
        }
    }
    sync_resources(state);
    consumed
}

fn active_inns(state: &Value) -> usize {
    let villagers = state
        .get("villagers")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    state
        .get("worksites")
        .and_then(Value::as_array)
        .map(|sites| {
            sites
                .iter()
                .filter(|site| {
                    if s(site, "kind", "") != "inn" || !b(site, "enabled", true) || n(&site["inputBuffer"], "beer", 0.0) + EPSILON < 0.144 {
                        return false;
                    }
                    ids(&site["workerIds"]).iter().any(|id| {
                        villagers
                            .iter()
                            .any(|v| s(v, "id", "") == id && s(v, "status", "") == "working")
                    })
                })
                .count()
        })
        .unwrap_or(0)
}
fn sync_population(state: &mut Value) {
    let villagers = state
        .get("villagers")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let sites = state
        .get("worksites")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    set_u(state, "population", villagers.len());
    set_u(
        state,
        "unemployed",
        villagers
            .iter()
            .filter(|v| s(v, "status", "") == "idle")
            .count(),
    );
    set_u(
        state,
        "churches",
        sites
            .iter()
            .filter(|v| s(v, "kind", "") == "religion" && s(v, "buildingType", "") == "church")
            .count(),
    );
    set_u(
        state,
        "cathedrals",
        sites
            .iter()
            .filter(|v| s(v, "kind", "") == "religion" && s(v, "buildingType", "") == "cathedral")
            .count(),
    );
    set_u(state, "taverns", active_inns(state));
}
fn assign_workers(state: &mut Value) -> usize {
    let before = idle_count(state);
    let count = state
        .get("worksites")
        .and_then(Value::as_array)
        .map(Vec::len)
        .unwrap_or(0);
    for site_index in 0..count {
        let (site_id, kind, required, x, y, mut workers, enabled) = {
            let site = &state["worksites"][site_index];
            (
                s(site, "id", "").to_owned(),
                s(site, "kind", "production").to_owned(),
                n(site, "requiredWorkers", 0.0).max(0.0) as usize,
                n(site, "x", 0.0),
                n(site, "y", 0.0),
                ids(&site["workerIds"]),
                b(site, "enabled", true),
            )
        };
        if !enabled {
            continue;
        }
        while workers.len() < required {
            let index = state["villagers"]
                .as_array()
                .and_then(|vs| vs.iter().position(|v| s(v, "status", "") == "idle"));
            let Some(index) = index else {
                break;
            };
            let villager = &mut state["villagers"][index];
            let id = s(villager, "id", "").to_owned();
            villager["status"] = json!("walking-to-work");
            villager["role"] = json!(if kind == "religion" {
                "priest"
            } else {
                "laborer"
            });
            villager["worksiteId"] = json!(site_id);
            villager["targetX"] = json!(x);
            villager["targetY"] = json!(y);
            remove(villager, "moveTarget");
            villager["movementQueue"] = json!([]);
            workers.push(id);
        }
        state["worksites"][site_index]["workerIds"] = json!(workers);
    }
    sync_population(state);
    before.saturating_sub(idle_count(state))
}
fn release_workers(state: &mut Value, site_id: &str) {
    if let Some(villagers) = state.get_mut("villagers").and_then(Value::as_array_mut) {
        for v in villagers.iter_mut() {
            if s(v, "worksiteId", "") != site_id {
                continue;
            }
            remove(v, "worksiteId");
            v["role"] = json!("laborer");
            v["status"] = json!("returning-to-campfire");
            for key in [
                "targetX",
                "targetY",
                "moveTarget",
                "blessingTargetId",
                "blessingReadyAt",
            ] {
                remove(v, key);
            }
            v["movementQueue"] = json!([]);
        }
    }
}
fn create_simulation() -> Value {
    let villagers: Vec<Value> = (0..8)
        .map(|i| make_villager(format!("villager-{}", i + 1), i))
        .collect();
    let mut state = json!({
        "month":1,"speed":40,"monthProgress":0,"monthlyHistory":[],
        "gold":1240,"food":860,"wood":340,"stone":210,
        "popularity":65,"population":8,"housing":8,"unemployed":8,
        "ration":1,"tax":"none","bribeCostPerVillager":null,"foodTypes":1,
        "taverns":0,"beerBarrels":0,"churches":0,"cathedrals":0,"blessedShare":0,"fear":0,
        "villagers":villagers,
        "worksites":[{"id":"mill","kind":"production","requiredWorkers":3,"workerIds":[],"enabled":true,
            "x":1455,"y":1100,"productionType":"mill","productionProgress":0}],
        "fearObjects":[],"spawnProgress":0,"elapsedSeconds":0,"nextVillagerId":9,
        "logistics":{"storages":[
            {"id":"stockpile","type":"stockpile","x":715,"y":1080,"capacitySlots":100,"moduleCount":0,"inventory":{"wood":340,"stone":210}},
            {"id":"storehouse","type":"granary","x":875,"y":1100,"capacitySlots":100,"moduleCount":0,"inventory":{"apples":860}}
        ]}
    });
    sync_resources(&mut state);
    assign_workers(&mut state);
    state
}
fn fear_factor(objects: &[Value], population: usize) -> i32 {
    if objects.is_empty() || population == 0 {
        return 0;
    }
    let good = objects
        .iter()
        .filter(|v| s(v, "kind", "") == "good")
        .count() as i32;
    let bad = objects.iter().filter(|v| s(v, "kind", "") == "bad").count() as i32;
    let diff = good - bad;
    if diff == 0 {
        return 0;
    }
    let levels = ((diff.abs() * 15) as f64 / population.max(1) as f64).floor() as i32;
    diff.signum() * levels.min(5)
}
fn fear_work(fear: f64) -> f64 {
    let level = fear.trunc().clamp(-5.0, 5.0);
    if level > 0.0 {
        1.0 - level * 0.1
    } else {
        1.0 + level.abs() * 0.1
    }
}
fn fear_damage(fear: f64) -> f64 {
    1.0 + fear.trunc().clamp(-5.0, 5.0) * 0.05
}
fn blessed_share(state: &mut Value) -> f64 {
    let elapsed = n(state, "elapsedSeconds", 0.0);
    let villagers = state
        .get("villagers")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let civilians: Vec<&Value> = villagers
        .iter()
        .filter(|v| s(v, "status", "") != "leaving")
        .collect();
    let blessed = civilians
        .iter()
        .filter(|v| n(v, "blessedUntil", 0.0) > elapsed)
        .count();
    let share = if civilians.is_empty() {
        0.0
    } else {
        blessed as f64 / civilians.len() as f64
    };
    set_n(state, "blessedShare", share);
    share
}
fn remove_worker_from_sites(state: &mut Value, id: &str) {
    if let Some(sites) = state.get_mut("worksites").and_then(Value::as_array_mut) {
        for site in sites.iter_mut() {
            if let Some(workers) = site.get_mut("workerIds").and_then(Value::as_array_mut) {
                workers.retain(|v| v.as_str() != Some(id));
            }
        }
    }
}
fn start_departure(state: &mut Value) -> bool {
    let villagers = state
        .get("villagers")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let sites = state
        .get("worksites")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut chosen: Option<(usize, bool)> = None;
    for (index, v) in villagers.iter().enumerate() {
        if s(v, "status", "") == "leaving"
            || v.get("cargo")
                .and_then(Value::as_array)
                .map(|a| !a.is_empty())
                .unwrap_or(false)
        {
            continue;
        }
        let id = s(v, "worksiteId", "");
        let production = sites
            .iter()
            .any(|site| s(site, "id", "") == id && s(site, "kind", "") == "production");
        match chosen {
            None => chosen = Some((index, production)),
            Some((_, old)) if production && !old => chosen = Some((index, true)),
            _ => {}
        }
    }
    let Some((index, _)) = chosen else {
        return false;
    };
    let id = s(&villagers[index], "id", "").to_owned();
    remove_worker_from_sites(state, &id);
    let elapsed = n(state, "elapsedSeconds", 0.0);
    let v = &mut state["villagers"][index];
    v["status"] = json!("leaving");
    v["departureStartedAt"] = json!(elapsed);
    v["role"] = json!("laborer");
    for key in ["worksiteId", "targetX", "targetY", "moveTarget"] {
        remove(v, key);
    }
    v["movementQueue"] = json!([]);
    sync_population(state);
    true
}
fn create_new_villager(state: &mut Value) {
    let next = n(state, "nextVillagerId", 1.0).max(1.0) as usize;
    let index = state["villagers"].as_array().map(Vec::len).unwrap_or(0);
    state["villagers"]
        .as_array_mut()
        .unwrap()
        .push(make_villager(format!("villager-{next}"), index));
    set_u(state, "nextVillagerId", next + 1);
    assign_workers(state);
    sync_population(state);
}
fn advance_population(state: &mut Value, delta: f64) -> usize {
    let delta = if delta.is_finite() {
        delta.max(0.0)
    } else {
        0.0
    };
    let elapsed = n(state, "elapsedSeconds", 0.0) + delta;
    set_n(state, "elapsedSeconds", elapsed);
    if let Some(vs) = state.get_mut("villagers").and_then(Value::as_array_mut) {
        vs.retain(|v| {
            if s(v, "status", "") != "leaving" {
                return true;
            }
            !b(v, "departed", false) && elapsed - n(v, "departureStartedAt", elapsed) < 60.0
        });
    }
    sync_population(state);
    let popularity = n(state, "popularity", 0.0);
    let population = n(state, "population", 0.0) as usize;
    let housing = n(state, "housing", 0.0) as usize;
    let unemployed = n(state, "unemployed", 0.0) as usize;
    let keep_lost = b(state, "keepLost", false);
    if keep_lost || popularity < 50.0 || population >= housing || unemployed >= IDLE_LIMIT {
        if keep_lost || popularity < 50.0 {
            set_n(state, "spawnProgress", 0.0);
        }
        sync_population(state);
        blessed_share(state);
        return 0;
    }
    set_n(
        state,
        "spawnProgress",
        n(state, "spawnProgress", 0.0) + (delta / MONTH_LENGTH) * (popularity / 100.0),
    );
    let mut spawned = 0;
    loop {
        let pop = state["villagers"].as_array().map(Vec::len).unwrap_or(0);
        if n(state, "spawnProgress", 0.0) < 1.0
            || pop >= n(state, "housing", 0.0) as usize
            || idle_count(state) >= IDLE_LIMIT
        {
            break;
        }
        set_n(state, "spawnProgress", n(state, "spawnProgress", 0.0) - 1.0);
        create_new_villager(state);
        spawned += 1;
    }
    blessed_share(state);
    spawned
}
fn recruit(state: &mut Value) -> bool {
    let index = state["villagers"]
        .as_array()
        .and_then(|vs| vs.iter().position(|v| s(v, "status", "") == "idle"));
    let Some(index) = index else {
        return false;
    };
    state["villagers"].as_array_mut().unwrap().remove(index);
    sync_population(state);
    true
}
fn set_housing(state: &mut Value, delta: f64) {
    set_n(
        state,
        "housing",
        (n(state, "housing", 8.0) + delta.trunc() * 8.0).max(8.0),
    );
}
fn ration_use(r: f64) -> f64 {
    if (r - 0.5).abs() < 0.00001 {
        0.1
    } else if (r - 1.0).abs() < 0.00001 {
        0.2
    } else if (r - 1.5).abs() < 0.00001 {
        0.32
    } else if (r - 2.0).abs() < 0.00001 {
        0.4
    } else {
        0.0
    }
}
fn ration_bonus(r: f64) -> f64 {
    if (r - 0.5).abs() < 0.00001 {
        -4.0
    } else if (r - 1.0).abs() < 0.00001 {
        0.0
    } else if (r - 1.5).abs() < 0.00001 {
        4.0
    } else if (r - 2.0).abs() < 0.00001 {
        8.0
    } else {
        -8.0
    }
}
fn tax_values(tax: &str) -> (f64, f64) {
    match tax {
        "bribe-generous" => (7.0, 0.0),
        "bribe-large" => (5.0, 0.0),
        "bribe-small" => (3.0, 0.0),
        "none" => (1.0, 0.0),
        "low" => (-2.0, 0.6),
        "medium" => (-4.0, 0.8),
        "high" => (-6.0, 1.0),
        "heavy" => (-8.0, 1.2),
        "extortionate" => (-12.0, 1.4),
        "cruel" => (-16.0, 1.8),
        _ => (1.0, 0.0),
    }
}
fn passive_religion(state: &Value) -> f64 {
    let working: std::collections::BTreeSet<_> = state["villagers"].as_array().into_iter().flatten()
        .filter(|villager| s(villager, "status", "") == "working")
        .map(|villager| s(villager, "id", ""))
        .collect();
    let active = |kind| state["worksites"].as_array().into_iter().flatten().any(|site| {
        s(site, "kind", "") == "religion" && s(site, "buildingType", "") == kind &&
            b(site, "enabled", true) && site["workerIds"].as_array().into_iter().flatten()
                .any(|id| id.as_str().is_some_and(|id| working.contains(id)))
    });
    (if active("church") { 1.0 } else { 0.0 }) +
        (if active("cathedral") { 2.0 } else { 0.0 })
}
const BEER_PER_RESIDENT: f64 = 0.144 / 30.0;
fn beer_service(state: &Value) -> (f64, Vec<(usize, f64)>) {
    let residents: Vec<_> = state["villagers"].as_array().into_iter().flatten()
        .filter(|v| s(v, "status", "") != "leaving").collect();
    let working: std::collections::BTreeSet<_> = residents.iter()
        .filter(|v| s(v, "status", "") == "working").map(|v| s(v, "id", "")).collect();
    let mut served = std::collections::BTreeSet::new();
    let mut service = Vec::new();
    for (index, site) in state["worksites"].as_array().into_iter().flatten().enumerate() {
        if s(site, "kind", "") != "inn" || !b(site, "enabled", true) ||
            !site["workerIds"].as_array().into_iter().flatten().any(|id| id.as_str().is_some_and(|id| working.contains(id))) {
            continue;
        }
        let stock = n(&site["inputBuffer"], "beer", 0.0);
        let capacity = ((stock + 1e-8) / BEER_PER_RESIDENT).floor().clamp(0.0, 30.0) as usize;
        if capacity == 0 { continue; }
        let x = n(site, "x", 0.0);
        let y = n(site, "y", 0.0);
        let mut customers: Vec<_> = residents.iter()
            .filter_map(|v| {
                let id = s(v, "id", "");
                let dx=n(v,"x",0.0)-x;
                let dy=n(v,"y",0.0)-y;
                let distance=dx*dx+dy*dy;
                (!served.contains(id) && distance<=450.0*450.0).then_some((id,distance))
            }).collect();
        customers.sort_by(|a,b| a.1.total_cmp(&b.1));
        customers.truncate(capacity);
        if customers.is_empty() { continue; }
        service.push((index,customers.len() as f64 * BEER_PER_RESIDENT));
        served.extend(customers.into_iter().map(|(id,_)| id));
    }
    let coverage = served.len() as f64 / residents.len().max(1) as f64;
    ((coverage*4.0).floor()*2.0, service)
}
fn popularity_modifiers(state: &mut Value) -> Value {
    sync_population(state);
    sync_resources(state);
    let pop = state["villagers"].as_array().map(Vec::len).unwrap_or(0);
    let objects = state
        .get("fearObjects")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let fear = fear_factor(&objects, pop);
    set_n(state, "fear", fear as f64);
    let ration = if n(state, "food", 0.0) <= 0.0 {
        0.0
    } else {
        n(state, "ration", 1.0)
    };
    let requested = pop as f64 * ration_use(ration);
    let ration_mod = if requested > n(state, "food", 0.0) + FOOD_EPSILON {
        -8.0
    } else {
        ration_bonus(ration)
    };
    let variety = if ration > 0.0 {
        (n(state, "foodTypes", 0.0).trunc() - 1.0).clamp(0.0, 3.0)
    } else {
        0.0
    };
    let tax = s(state, "tax", "none");
    let (tax_pop, _) = tax_values(tax);
    let keep_lost = b(state, "keepLost", false);
    let bribe = !keep_lost && tax.starts_with("bribe-");
    let bribe_cost = if bribe && !state["bribeCostPerVillager"].is_null() {
        pop as f64 * n(state, "bribeCostPerVillager", 0.0).max(0.0)
    } else {
        0.0
    };
    let bribe_paid =
        bribe && !state["bribeCostPerVillager"].is_null() && n(state, "gold", 0.0) >= bribe_cost;
    let tax_mod = if keep_lost {
        0.0
    } else if bribe {
        if bribe_paid {
            tax_pop
        } else {
            0.0
        }
    } else {
        tax_pop
    };
    let (beer, _) = beer_service(state);
    let religion = passive_religion(state);
    let blessings = (n(state, "blessedShare", 0.0).clamp(0.0, 1.0) * 8.0).round();
    let fear_mod = fear.clamp(-5, 5) as f64;
    json!({"ration":ration_mod,"variety":variety,"tax":tax_mod,"beer":beer,"religionPassive":religion,
        "blessings":blessings,"fear":fear_mod,"total":ration_mod+variety+tax_mod+beer+religion+blessings+fear_mod})
}
fn settle_month(state: &mut Value) -> Value {
    sync_population(state);
    sync_resources(state);
    let population = state["villagers"].as_array().map(Vec::len).unwrap_or(0);
    let tax_name = s(state, "tax", "none").to_owned();
    let (tax_pop, gold_per) = tax_values(&tax_name);
    let ration = if n(state, "food", 0.0) <= 0.0 {
        0.0
    } else {
        n(state, "ration", 1.0)
    };
    let requested = population as f64 * ration_use(ration);
    let consumed = consume_food(state, requested);
    let shortage = requested > 0.0 && consumed + FOOD_EPSILON < requested;
    let mut messages: Vec<String> = Vec::new();
    if shortage || (ration == 0.0 && n(state, "ration", 1.0) > 0.0) {
        let elapsed = n(state, "elapsedSeconds", 0.0);
        if let Some(patient) = state["villagers"].as_array_mut().into_iter().flatten()
            .find(|v| s(v, "status", "") != "leaving" && n(v, "illUntil", 0.0) <= elapsed)
        {
            set_n(patient, "illUntil", elapsed + 45.0);
            messages.push("Niedożywiony mieszkaniec zachorował i pracuje wolniej.".into());
        }
    }
    let ration_mod = if shortage { -8.0 } else { ration_bonus(ration) };
    let variety = if ration > 0.0 {
        (n(state, "foodTypes", 0.0).trunc() - 1.0).clamp(0.0, 3.0)
    } else {
        0.0
    };
    let objects = state
        .get("fearObjects")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let fear = fear_factor(&objects, population);
    set_n(state, "fear", fear as f64);
    let (beer, service) = beer_service(state);
    let mut beer_consumed=0.0;
    for (index, amount) in service {
        let site=&mut state["worksites"][index];
        let stock=n(&site["inputBuffer"],"beer",0.0);
        site["inputBuffer"]["beer"]=json!((stock-amount).max(0.0));
        beer_consumed+=amount;
    }
    let religion = passive_religion(state);
    let blessings = (n(state, "blessedShare", 0.0).clamp(0.0, 1.0) * 8.0).round();
    let fear_mod = fear.clamp(-5, 5) as f64;
    let keep_lost = b(state, "keepLost", false);
    let is_bribe = !keep_lost && tax_name.starts_with("bribe-");
    let bribe_cost = if is_bribe && !state["bribeCostPerVillager"].is_null() {
        population as f64 * n(state, "bribeCostPerVillager", 0.0).max(0.0)
    } else {
        0.0
    };
    let bribe_paid =
        is_bribe && !state["bribeCostPerVillager"].is_null() && n(state, "gold", 0.0) >= bribe_cost;
    let tax_mod = if keep_lost {
        0.0
    } else if is_bribe {
        if bribe_paid {
            tax_pop
        } else {
            0.0
        }
    } else {
        tax_pop
    };
    let taxes = if keep_lost || is_bribe {
        0.0
    } else {
        population as f64 * gold_per
    };
    let modifiers = json!({"ration":ration_mod,"variety":variety,"tax":tax_mod,"beer":beer,
        "religionPassive":religion,"blessings":blessings,"fear":fear_mod,
        "total":ration_mod+variety+tax_mod+beer+religion+blessings+fear_mod});
    let before = n(state, "popularity", 0.0);
    let after = (before + n(&modifiers, "total", 0.0)).clamp(0.0, 100.0);
    set_n(state, "popularity", after);
    set_n(
        state,
        "gold",
        (n(state, "gold", 0.0) + taxes - if bribe_paid { bribe_cost } else { 0.0 }).max(0.0),
    );
    let mut left = 0;
    let overcrowded = state["villagers"].as_array().into_iter().flatten()
        .filter(|villager| s(villager, "status", "") != "leaving")
        .count() as f64 > n(state, "housing", 0.0);
    if (overcrowded || after < 50.0) && population > 0 && start_departure(state) {
        left = 1;
        messages.push(if overcrowded { "Brak wolnych mieszkań. Jeden mieszkaniec opuszcza zamek.".into() }
            else { "Popularność spadła poniżej 50 — mieszkaniec opuszcza zamek, a jego miejsce pracy zostaje zwolnione.".into() });
    }
    sync_population(state);
    let unemployed = n(state, "unemployed", 0.0) as usize;
    let post_pop = n(state, "population", 0.0) as usize;
    if keep_lost {
        messages.push("Bez donżonu nie pobierasz podatków ani nie przyjmujesz nowych mieszkańców.".into());
    }
    if !keep_lost && after >= 50.0 && post_pop < n(state, "housing", 0.0) as usize && unemployed < IDLE_LIMIT {
        messages.push(
            "Ognisko przyciąga nowych mieszkańców. Tempo przyrostu zależy od popularności.".into(),
        );
    }
    if is_bribe && state["bribeCostPerVillager"].is_null() {
        messages.push("Koszt łapówki nie jest określony — jej bonus nie został naliczony.".into());
    } else if is_bribe && !bribe_paid {
        messages.push("Brak złota na łapówkę — bonus popularności nie został naliczony.".into());
    }
    sync_resources(state);
    if n(state, "food", 0.0) <= 0.0 {
        messages.push("Spichlerz jest pusty. Racje żywnościowe spadły do zera.".into());
    }
    if unemployed >= IDLE_LIMIT {
        messages.push("Ognisko osiągnęło limit 24 bezrobotnych chłopów.".into());
    }
    if before >= 50.0 && after < 50.0 {
        messages
            .push("Popularność spadła poniżej progu 50 — przyrost ludności zatrzymuje się.".into());
    }
    let month = n(state, "month", 1.0) as usize + 1;
    set_u(state, "month", month);
    json!({"month":month,"foodConsumed":consumed,"beerConsumed":beer_consumed,"taxes":taxes,"bribeCost":if bribe_paid{bribe_cost}else{0.0},
        "popularityChange":n(&modifiers,"total",0.0),"spawnedVillagers":0,"leftVillagers":left,
        "messages":messages,"modifiers":modifiers,"unemployed":n(state,"unemployed",0.0),"population":n(state,"population",0.0)})
}
fn advance_simulation(state: &mut Value, real_delta: f64) -> Value {
    let delta = if real_delta.is_finite() {
        real_delta.max(0.0)
    } else {
        0.0
    };
    let scaled = delta * (n(state, "speed", 40.0) / 40.0);
    advance_population(state, scaled);
    set_n(
        state,
        "monthProgress",
        n(state, "monthProgress", 0.0) + scaled,
    );
    let mut reports = Vec::new();
    while n(state, "monthProgress", 0.0) >= MONTH_LENGTH {
        set_n(
            state,
            "monthProgress",
            n(state, "monthProgress", 0.0) - MONTH_LENGTH,
        );
        let report = settle_month(state);
        reports.push(report.clone());
        if let Some(history) = state
            .get_mut("monthlyHistory")
            .and_then(Value::as_array_mut)
        {
            history.push(report);
            if history.len() > 12 {
                let excess = history.len() - 12;
                history.drain(0..excess);
            }
        }
    }
    json!(reports)
}
fn add_worksite(state: &mut Value, mut site: Value) -> usize {
    if !site.is_object() {
        return 0;
    }
    site["enabled"] = json!(b(&site, "enabled", true));
    site["workerIds"] = json!([]);
    if state.get("worksites").and_then(Value::as_array).is_none() {
        state["worksites"] = json!([]);
    }
    state["worksites"].as_array_mut().unwrap().push(site);
    assign_workers(state)
}
fn set_worksite_enabled(state: &mut Value, id: &str, enabled: bool) -> bool {
    let index = state
        .get("worksites")
        .and_then(Value::as_array)
        .and_then(|vs| vs.iter().position(|v| s(v, "id", "") == id));
    let Some(index) = index else {
        return false;
    };
    if b(&state["worksites"][index], "enabled", true) == enabled {
        return false;
    }
    state["worksites"][index]["enabled"] = json!(enabled);
    if !enabled {
        release_workers(state, id);
        state["worksites"][index]["workerIds"] = json!([]);
    }
    assign_workers(state);
    sync_population(state);
    true
}
fn remove_worksite(state: &mut Value, id: &str) -> bool {
    let before = state
        .get("worksites")
        .and_then(Value::as_array)
        .map(Vec::len)
        .unwrap_or(0);
    if let Some(sites) = state.get_mut("worksites").and_then(Value::as_array_mut) {
        sites.retain(|v| s(v, "id", "") != id);
    }
    let after = state
        .get("worksites")
        .and_then(Value::as_array)
        .map(Vec::len)
        .unwrap_or(0);
    if before == after {
        return false;
    }
    release_workers(state, id);
    assign_workers(state);
    sync_population(state);
    true
}

fn process(request: Value) -> Result<Value, String> {
    let op = s(&request, "operation", "");
    let args = request.get("args").cloned().unwrap_or_else(|| json!({}));
    let mut state = request.get("state").cloned().unwrap_or(Value::Null);
    let result = match op {
        "create_simulation" => create_simulation(),
        "campfire_idle_position" => {
            let (x, y) = campfire_position(n(&args, "index", 0.0).max(0.0) as usize);
            json!({"x":x,"y":y})
        }
        "calculate_fear_factor" => {
            let objects = args
                .get("objects")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            json!(fear_factor(
                &objects,
                n(&args, "population", 0.0).max(0.0) as usize
            ))
        }
        "fear_work_multiplier" => json!(fear_work(n(&args, "fear", 0.0))),
        "fear_damage_multiplier" => json!(fear_damage(n(&args, "fear", 0.0))),
        "active_inn_count" => json!(active_inns(&state)),
        "sync_population_counters" => {
            sync_population(&mut state);
            state
        }
        "sync_resource_counters" => {
            sync_resources(&mut state);
            state
        }
        "total_resource" => json!(total_resource(&state, s(&args, "resource", ""))),
        "assign_available_workers" => {
            let value = assign_workers(&mut state);
            json!({"state":state,"value":value})
        }
        "add_worksite" => {
            let value = add_worksite(&mut state, args.get("site").cloned().unwrap_or(Value::Null));
            json!({"state":state,"value":value})
        }
        "set_worksite_enabled" => {
            let value = set_worksite_enabled(
                &mut state,
                s(&args, "worksiteId", ""),
                b(&args, "enabled", false),
            );
            json!({"state":state,"value":value})
        }
        "remove_worksite" => {
            let value = remove_worksite(&mut state, s(&args, "worksiteId", ""));
            json!({"state":state,"value":value})
        }
        "update_blessed_share" => {
            let value = blessed_share(&mut state);
            json!({"state":state,"value":value})
        }
        "advance_population" => {
            let value = advance_population(&mut state, n(&args, "deltaSeconds", 0.0));
            json!({"state":state,"value":value})
        }
        "recruit_from_campfire" => {
            let value = recruit(&mut state);
            json!({"state":state,"value":value})
        }
        "set_hovel_capacity" => {
            set_housing(&mut state, n(&args, "delta", 0.0));
            state
        }
        "get_popularity_modifiers" => {
            let value = popularity_modifiers(&mut state);
            json!({"state":state,"value":value})
        }
        "settle_month" => {
            let value = settle_month(&mut state);
            json!({"state":state,"value":value})
        }
        "advance_simulation" => {
            let value = advance_simulation(&mut state, n(&args, "deltaSeconds", 0.0));
            json!({"state":state,"value":value})
        }
        "set_game_speed" => {
            let speed = n(&args, "next", 40.0).round().clamp(MIN_SPEED, MAX_SPEED);
            set_n(&mut state, "speed", speed);
            json!({"state":state,"value":speed})
        }
        "deposit_stored_resource" => {
            let id = s(&args, "storageId", "").to_owned();
            let resource = s(&args, "resource", "").to_owned();
            let amount = n(&args, "amount", 0.0);
            let mut deposited = 0.0;
            if let Some(stores) = state
                .get_mut("logistics")
                .and_then(|v| v.get_mut("storages"))
                .and_then(Value::as_array_mut)
            {
                if let Some(store) = stores.iter_mut().find(|v| s(v, "id", "") == id) {
                    deposited = deposit(store, &resource, amount);
                }
            }
            sync_resources(&mut state);
            json!({"state":state,"value":deposited})
        }
        "spend_stored_resource" => {
            let value = spend_resource(
                &mut state,
                s(&args, "resource", ""),
                n(&args, "amount", 0.0),
            );
            json!({"state":state,"value":value})
        }
        "consume_stored_food" => {
            let value = consume_food(&mut state, n(&args, "amount", 0.0));
            json!({"state":state,"value":value})
        }
        "get_state" => state,
        "" => return Err("Missing operation name".into()),
        _ => return Err(format!("Unsupported Rust engine operation: {op}")),
    };
    Ok(result)
}
fn dispatch_inner(bytes: &[u8]) -> Vec<u8> {
    let response = match serde_json::from_slice::<Value>(bytes) {
        Ok(request) => match process(request) {
            Ok(result) => json!({"ok":true,"result":result}),
            Err(error) => json!({"ok":false,"error":error}),
        },
        Err(error) => json!({"ok":false,"error":format!("Invalid JSON request: {error}")}),
    };
    serde_json::to_vec(&response)
        .unwrap_or_else(|_| br#"{"ok":false,"error":"serialization failed"}"#.to_vec())
}
fn layout(length: u32) -> Option<Layout> {
    Layout::array::<u8>((length as usize).max(1)).ok()
}

#[no_mangle]
pub extern "C" fn alloc(length: u32) -> u32 {
    let Some(layout) = layout(length) else {
        return 0;
    };
    unsafe { alloc_zeroed(layout) as u32 }
}
#[no_mangle]
pub extern "C" fn dealloc(pointer: u32, length: u32) {
    if pointer == 0 {
        return;
    }
    if let Some(layout) = layout(length) {
        unsafe { heap_dealloc(pointer as *mut u8, layout) };
    }
}
#[no_mangle]
pub extern "C" fn dispatch(pointer: u32, length: u32) -> u64 {
    if pointer == 0 || length == 0 {
        return 0;
    }
    let input = unsafe { std::slice::from_raw_parts(pointer as *const u8, length as usize) };
    let output = dispatch_inner(input);
    let size = output.len().min(u32::MAX as usize) as u32;
    let Some(layout) = layout(size) else {
        return 0;
    };
    let output_pointer = unsafe { alloc_zeroed(layout) };
    if output_pointer.is_null() {
        return 0;
    }
    unsafe {
        ptr::copy_nonoverlapping(output.as_ptr(), output_pointer, size as usize);
    }
    ((output_pointer as u64) << 32) | size as u64
}
#[no_mangle]
pub extern "C" fn free_result(pointer: u32, length: u32) {
    dealloc(pointer, length);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn initial_state_matches_current_game() {
        let state = create_simulation();
        assert_eq!(n(&state, "month", 0.0), 1.0);
        assert_eq!(n(&state, "gold", 0.0), 1240.0);
        assert_eq!(n(&state, "food", 0.0), 860.0);
        assert_eq!(n(&state, "population", 0.0), 8.0);
        assert_eq!(n(&state, "unemployed", 0.0), 5.0);
        assert_eq!(ids(&state["worksites"][0]["workerIds"]).len(), 3);
    }
    #[test]
    fn month_accounting_matches_typescript_rules() {
        let mut state = create_simulation();
        let report = settle_month(&mut state);
        assert!((n(&report, "foodConsumed", 0.0) - 1.6).abs() < 1e-9);
        assert_eq!(n(&state, "month", 0.0), 2.0);
        state["tax"] = json!("low");
        let report = settle_month(&mut state);
        assert!((n(&report, "taxes", 0.0) - 4.8).abs() < 1e-9);
        assert!((n(&state, "gold", 0.0) - 1244.8).abs() < 1e-9);
    }
    #[test]
    fn growth_respects_housing_and_assigns_new_villager() {
        let mut state = create_simulation();
        state["popularity"] = json!(100);
        set_housing(&mut state, 1.0);
        assert_eq!(advance_population(&mut state, 30.0), 1);
        assert_eq!(n(&state, "population", 0.0), 9.0);
        assert_eq!(n(&state, "unemployed", 0.0), 6.0);
    }
    #[test]
    fn worksite_pause_releases_workers() {
        let mut state = create_simulation();
        assert!(set_worksite_enabled(&mut state, "mill", false));
        assert_eq!(ids(&state["worksites"][0]["workerIds"]).len(), 0);
        assert_eq!(
            state["villagers"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|v| s(v, "status", "") == "returning-to-campfire")
                .count(),
            3
        );
    }
    #[test]
    fn abi_serializes_a_valid_json_result() {
        let output = dispatch_inner(br#"{"operation":"create_simulation","state":null,"args":{}}"#);
        let value: Value = serde_json::from_slice(&output).unwrap();
        assert_eq!(value["ok"], true);
        assert_eq!(value["result"]["population"], 8);
    }
}
