import BoardView from "../board/BoardView";

export const dynamic = "force-dynamic";

export default function Home() {
  const apiUrl =
    process.env["KANBAN_API_URL"]?.trim() ||
    process.env["NEXT_PUBLIC_API_URL"]?.trim() ||
    undefined;
  const allowLocalMode =
    process.env["KANBAN_ALLOW_LOCAL_MODE"]?.trim().toLowerCase() === "true";

  if (!apiUrl && !allowLocalMode) {
    return (
      <div className="kanban">
        <main className="grid min-h-0 flex-1 place-items-center overflow-y-auto px-5 py-8">
          <section className="auth-card" aria-labelledby="config-error-heading">
            <div className="flex flex-col gap-1.5">
              <p className="brand">AgentLane</p>
              <h1 id="config-error-heading">Backend API not configured</h1>
              <p>
                Set <code>KANBAN_API_URL</code> (or{" "}
                <code>NEXT_PUBLIC_API_URL</code>) to connect AgentLane to its
                PostgreSQL backend, or run <code>npm run dev:api</code> to start
                the full stack locally.
              </p>
            </div>
            <p className="hint">
              For local-only development or browser UI tests without a backend,
              explicitly opt in with <code>KANBAN_ALLOW_LOCAL_MODE=true</code>.
            </p>
          </section>
        </main>
      </div>
    );
  }

  return <BoardView apiUrl={apiUrl} />;
}
