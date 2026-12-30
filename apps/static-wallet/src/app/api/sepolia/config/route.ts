import { ConfigurationError, getSepoliaManifest } from "../../../../server/sepolia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(getSepoliaManifest(), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof ConfigurationError
            ? error.message
            : "Sepolia server configuration is unavailable.",
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
