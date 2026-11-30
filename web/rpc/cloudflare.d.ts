// The one Workers runtime global the RPC proxy uses beyond the DOM's, typed as far as it uses it.
interface CacheStorage {
  /** The Worker's cache in the data center that runs it. */
  readonly default: Cache;
}
