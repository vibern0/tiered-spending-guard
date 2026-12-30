# Code review

Keep JSX `.map()` callbacks to rendering one row. Extract a named component when a row needs branching, derived labels, or action controls. Keep the React key on the element returned by the callback.

Static-wallet ESLint flags inline block-bodied `.map()` callbacks rendered directly in JSX and limits functions in `.tsx` files to 50 lines. Check expression-bodied callbacks for row logic during review.

Prefer one primary React component per file. Give a child component its own file beside its parent when it owns a distinct interaction or when extracting a self-contained section makes the parent easier to read. Keep small, single-use children that mainly render parent-provided props in the parent file. Review this boundary alongside the lint checks.
