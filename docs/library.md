# The library

The owner's films, series, books and games, with a rating, a review and a consumed mark for each.
The rules are in [`src/library/library.ts`](../src/library/library.ts), and Claude reaches them
through the MCP server at `/mcp`.

## Connect Claude

Create a key. The first line is the key, for Claude. The second is its hash, for the server.

<!-- key -->
```bash
node -e 'const c=require("node:crypto");const k=c.randomBytes(32).toString("hex");console.log(k+"\n"+c.createHash("sha256").update(k).digest("hex"))'
```

1. Set `MCP_API_KEY_SHA256` on the server to the hash, and `LIBRARY_LANGUAGE` to the language you
   want titles in, such as `es-ES`.
2. In Claude, add a custom connector with the address `https://<your deployment>/mcp` and a request
   header `x-api-key` holding the key.

The server never sees the key outside a request, so keep it in a password manager. To replace it,
repeat both steps. Without a valid hash `/mcp` answers 503 and the rest of the API is unaffected.

## Import from IMDb

Export your ratings and your watchlist from IMDb, then preview:

```bash
npm run library:import -- --ratings ratings.csv --watchlist watchlist.csv
```

It names the database it would write to, taken from `SUPABASE_URL`, and lists what it would do. Add
`--apply` to do it. Running it twice changes nothing the second time, and nothing already rated in
the library is touched. It needs `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `TMDB_API_KEY`.

## Export and restore

Supabase's free plan keeps no backups, so this file is the backup:

```bash
npm run library:export -- ~/Documents/serapeum-library.json
```

To restore it into an **empty** library whose migrations are applied, set `EXPORT_FILE`,
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, and run this. It needs `jq`.

<!-- restore -->
```bash
set -o pipefail
jq -c '.items as $all | range(0; $all | length; 100) | $all[. : . + 100]' "$EXPORT_FILE" |
  while IFS= read -r batch; do
    printf '%s' "$batch" | curl --silent --show-error --fail-with-body \
      "$SUPABASE_URL/rest/v1/library_items" \
      -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
      -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
      -H 'Content-Type: application/json' \
      --data-binary @- || exit 1
  done
```

If it stops halfway, empty the table before trying again.
