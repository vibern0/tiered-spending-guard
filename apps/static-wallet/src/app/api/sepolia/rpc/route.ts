import { forwardSepoliaRpc } from "../../../../server/sepolia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return forwardSepoliaRpc(request);
}
