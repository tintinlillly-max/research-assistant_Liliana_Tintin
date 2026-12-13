# Where the keys live

Every secret for this site lives in `.env.local` in the project folder. That file is listed in `.gitignore`, so it is not saved to git. The page files (`index.html`, `css/`, `js/`) do not contain API keys.

The server reads `.env.local` when it starts. The browser only receives the Supabase project URL and the Supabase anon key, and only from `GET /api/public-config` after the server is running. Those two values are meant to be used in the browser. They do not unlock the tables by themselves. Row Level Security is on for `students`, `recordings`, `articles`, and `study_settings`. A visitor who is not signed in gets no rows. Any account that can sign in to this Supabase project can read the tables, so keep only the one teacher user in Authentication.

These keys stay on the server and are never sent to the page:

- `SUPABASE_SERVICE_ROLE_KEY`
- `ASSEMBLYAI_API_KEY`
- `OPENAI_API_KEY`
- `OPENROUTER_API_KEY`
- `GROQ_API_KEY`
- `SEMANTIC_SCHOLAR_API_KEY` (optional)

The server only answers browser requests that come from `APP_ORIGIN` (by default `http://localhost:3000`). It also refuses to serve `.env` files and the `server` folder.

# How to rotate a key

1. In the provider’s website, create a new key and delete the old one (Supabase, AssemblyAI, OpenAI, OpenRouter, Groq, or Semantic Scholar).
2. Open `.env.local` and replace the old value. Do not put the new value in any other file.
3. Stop the server and start it again (`npm start` inside the `server` folder) so it reads the new file.
4. If you rotated the Supabase anon key, the next page load picks it up from `/api/public-config`. You do not edit the HTML.

If a key may have been pasted into a chat, a screenshot, or a commit, treat it as public: delete it at the provider and make a new one.
