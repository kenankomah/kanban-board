"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="kanban">
      <main className="empty">
        <h1>We could not display this board</h1>
        <button className="primary" onClick={reset}>
          Try again
        </button>
      </main>
    </div>
  );
}
