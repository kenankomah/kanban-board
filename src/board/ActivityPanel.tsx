"use client";
import { useEffect, useMemo, useState } from "react";
import type { ActivityEventDto } from "../../shared/contracts";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import type { Board } from "./model";

function formatEventDetails(event: ActivityEventDto): string {
  const c = event.changes ?? {};
  const parts: string[] = [];
  if (typeof c.taskKey === "string") parts.push(c.taskKey);
  if (typeof c.title === "string") parts.push(`“${c.title}”`);
  if (typeof c.fromColumn === "string" && typeof c.toColumn === "string") {
    parts.push(`${c.fromColumn} → ${c.toColumn}`);
  } else if (typeof c.columnName === "string") {
    parts.push(`in ${c.columnName}`);
  }
  if (typeof c.assigneeLabel === "string") {
    parts.push(`assigned to ${c.assigneeLabel}`);
  }
  if (typeof c.excerpt === "string") {
    parts.push(`“${c.excerpt}”`);
  }
  return parts.join(" · ");
}

export function ActivityPanel({ board }: { board: Board }) {
  const store = useWorkspaceActions();
  const { realtimeStatus } = useWorkspace();
  const client = store.apiClient;
  const [events, setEvents] = useState<ActivityEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "user" | "agent">("all");

  useEffect(() => {
    if (!client) return;
    let active = true;
    client
      .listBoardActivity(board.id)
      .then((res) => {
        if (!active) return;
        setEvents(res.events);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Could not load board activity.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [client, board.id]);

  // Append live Socket.IO events for this board in real time
  useEffect(() => {
    if (!store.subscribeRealtimeEvents) return;
    return store.subscribeRealtimeEvents((rtEvent) => {
      if (rtEvent.boardId !== board.id) return;
      const incoming = rtEvent.payload.activityEvent;
      if (!incoming) return;
      setEvents((prev) => {
        if (prev.some((item) => item.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 100);
      });
    });
  }, [store, board.id]);

  const counts = useMemo(() => {
    let humans = 0;
    let agents = 0;
    for (const ev of events) {
      if (ev.actorType === "agent") agents++;
      else humans++;
    }
    return { all: events.length, humans, agents };
  }, [events]);

  const visibleEvents = useMemo(() => {
    if (filter === "all") return events;
    if (filter === "agent") {
      return events.filter((ev) => ev.actorType === "agent");
    }
    return events.filter((ev) => ev.actorType !== "agent");
  }, [events, filter]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <p className="summary">
          <strong>{board.name}</strong> ·{" "}
          {realtimeStatus === "connected"
            ? "Live updates connected"
            : realtimeStatus === "connecting"
              ? "Connecting live updates…"
              : "REST polling fallback"}
        </p>
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Filter activity by actor"
        >
          <button
            type="button"
            className={filter === "all" ? "primary" : "secondary"}
            onClick={() => setFilter("all")}
          >
            All ({counts.all})
          </button>
          <button
            type="button"
            className={filter === "user" ? "primary" : "secondary"}
            onClick={() => setFilter("user")}
          >
            Humans ({counts.humans})
          </button>
          <button
            type="button"
            className={filter === "agent" ? "primary" : "secondary"}
            onClick={() => setFilter("agent")}
          >
            Agents ({counts.agents})
          </button>
        </div>
      </div>

      {error && <p role="alert">{error}</p>}
      {loading && <p>Loading activity…</p>}

      {!loading && visibleEvents.length === 0 ? (
        <p className="summary">No matching activity events yet.</p>
      ) : (
        <ul className="activity-list">
          {visibleEvents.map((ev) => {
            const detail = formatEventDetails(ev);
            return (
              <li
                className="activity-item flex flex-col gap-[3px] rounded-lg border border-solid border-line bg-paper px-2.5 py-2"
                key={ev.id}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[0.85rem]">
                  <span>
                    <span
                      className={
                        ev.actorType === "agent"
                          ? "badge badge-inferred"
                          : "badge"
                      }
                    >
                      {ev.actorType === "agent" ? "agent" : "human"}
                    </span>{" "}
                    <strong>{ev.action}</strong>
                  </span>
                  <small>{new Date(ev.createdAt).toLocaleString()}</small>
                </div>
                <div className="text-[0.85rem]">{ev.actorLabel}</div>
                {detail && <small className="text-muted">{detail}</small>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
