// Bundler receipts can arrive before all read RPC replicas have the block.
// Never retry a submission here or treat an inconsistent nonempty result as missing.
/**
 * Retries a read up to five times at one-second intervals on known replica lag or a missing value.
 * Returns the last value if it remains missing and propagates unrelated read errors immediately.
 */
export async function readAfterInclusion<T>(
  read: () => Promise<T>,
  missing: (value: T) => boolean = () => false,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await read();
      if (!missing(result) || attempt === 5) return result;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !/block not found|unknown block|header not found|block range extends beyond current head block/i.test(
          error.message,
        )
      )
        throw error;
      if (attempt === 5)
        throw Error("The RPC cannot see the requested block yet. Refresh to check again.");
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
