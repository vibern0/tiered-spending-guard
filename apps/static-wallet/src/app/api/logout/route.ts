export function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (
    !origin ||
    !URL.canParse(origin) ||
    new URL(origin).host !== request.headers.get("host") ||
    request.headers.get("sec-fetch-site") !== "same-origin"
  )
    return new Response(null, { status: 403 });
  // Clearing cookies via this header would also affect sibling sites.
  return new Response(null, {
    status: 204,
    headers: { "Clear-Site-Data": '"cache", "storage"', "Cache-Control": "no-store" },
  });
}
