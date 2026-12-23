const DRAWINGS = import.meta.glob<string>('./drawings/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});
const drawingOf = (name: string): string | undefined => DRAWINGS[`./drawings/${name}.svg`];

/** Whether the tile of a viewer is the large one, for which it has a drawing of its own. */
export const isLarge = (id: string): boolean => drawingOf(`${id}-large`) !== undefined;

/** What a viewer looks like, on the color of its area. A viewer without a drawing has only that. */
export function Drawing({ id, large = false }: { id: string; large?: boolean }) {
  const small = drawingOf(id);
  return (
    <span className="drawing">
      {small !== undefined && (
        <picture>
          {large && <source media="(min-width: 621px)" srcSet={drawingOf(`${id}-large`)} />}
          <img src={small} alt="" />
        </picture>
      )}
    </span>
  );
}
