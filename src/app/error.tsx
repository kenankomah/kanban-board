"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="kanban">
      <main className="grid flex-1 place-items-center content-center gap-5 p-6 text-center font-bold text-muted">
        <h1>We could not display this board</h1>
        <button className="primary" onClick={reset}>
          Try again
        </button>
      </main>
    </div>
  );
}
