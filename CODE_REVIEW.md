# Code review

Keep JSX `.map()` callbacks to rendering one row. Extract a named component when a row needs branching, derived labels, or action controls. Keep the React key on the element returned by the callback.

Static-wallet ESLint flags inline block-bodied `.map()` callbacks rendered directly in JSX and limits functions in `.tsx` files to 50 lines. Check expression-bodied callbacks for row logic during review.
