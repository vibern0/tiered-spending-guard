import { walletBackupResponse } from "../walletBackupAuth";

export const runtime = "nodejs";

export function POST(request: Request) {
  return walletBackupResponse(request, "options");
}
