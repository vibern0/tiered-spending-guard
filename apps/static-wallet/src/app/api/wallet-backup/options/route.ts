import { walletBackupResponse } from "../../../../server/walletBackupAuth";

export const runtime = "nodejs";

export function POST(request: Request) {
  return walletBackupResponse(request, "options");
}
