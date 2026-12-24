// @version 1.0.0
// Raw request-path validation for the edge middleware (T-20261208-007 item 2).
//
// The App Router decodes dynamic segments when it builds the `params` object.
// A malformed percent-encoding (`%`, `%zz`, an incomplete UTF-8 sequence such
// as `%E0%A4%A`) makes that decode throw, and the throw happens below the
// route handler — the caller sees a 5xx instead of a 4xx, and no handler-level
// guard can catch it. The middleware runs before route matching, so it checks
// the raw pathname here and rejects it up front.
//
// Any escape that `decodeURIComponent` accepts is also accepted by the router,
// so a whole-path pre-decode is a sufficient (and conservative) test: a path
// that decodes cleanly is left untouched; one that throws is refused.

/** True when `pathname` contains a `%` escape that is not valid percent-encoding. */
export function hasMalformedPercentEncoding(pathname: string): boolean {
  if (!pathname.includes("%")) return false;
  try {
    decodeURIComponent(pathname);
    return false;
  } catch {
    return true;
  }
}
