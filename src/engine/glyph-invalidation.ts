import { Container, Mesh } from "pixi.js";
import { GlyphDisplay } from "./glyph.ts";

/**
 * Observe a glyph layer once and invalidate its GPU batch only when that layer changes.
 * Transform updates are intercepted at the Pixi Container boundary; glyph text/color
 * changes and nested child additions/removals use the same invalidation callback.
 */
export function watchGlyphLayer(root: Container, invalidate: () => void): void {
  const watched = new WeakSet<Container>();

  const attach = (node: Container): void => {
    if (node instanceof Mesh || watched.has(node)) return;
    watched.add(node);

    const originalUpdate = node._onUpdate;
    node._onUpdate = function (point?: Parameters<Container["_onUpdate"]>[0]): void {
      originalUpdate.call(this, point);
      invalidate();
    };

    if (node instanceof GlyphDisplay) node.setRecordsChangedListener(invalidate);

    node.on("childAdded", (child) => {
      if (child instanceof Container) attach(child);
      invalidate();
    });
    node.on("childRemoved", invalidate);

    for (const child of node.children) if (child instanceof Container) attach(child);
  };

  attach(root);
}
