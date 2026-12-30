"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  ActivityEventDto,
  InvitationDto,
  MemberDto,
  WorkspaceRoleDto,
} from "../../shared/contracts";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";

export function WorkspacePanel({ close }: { close: () => void }) {
  const store = useWorkspaceActions();
  const { auth } = useWorkspace();
  const client = store.apiClient;
  const workspaceId = auth?.activeWorkspaceId ?? null;
  const activeRole = auth?.activeRole ?? null;
  const isOwner = activeRole === "owner";

  const [tab, setTab] = useState<"members" | "activity" | "workspaces">(
    "members",
  );
  const [members, setMembers] = useState<MemberDto[]>([]);
  const [invitations, setInvitations] = useState<InvitationDto[]>([]);
  const [events, setEvents] = useState<ActivityEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRoleDto>("editor");
  const [inviteHours, setInviteHours] = useState("72");
  const [lastToken, setLastToken] = useState("");

  const [acceptToken, setAcceptToken] = useState("");
  const [newWorkspaceName, setNewWorkspaceName] = useState("");

  const reload = useCallback(() => {
    setLoading(true);
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!client || !workspaceId) return;
    let active = true;
    const promises = [
      client.listMembers(workspaceId),
      client.listWorkspaceActivity(workspaceId),
      isOwner ? client.listInvitations(workspaceId) : Promise.resolve([]),
    ] as const;

    Promise.all(promises)
      .then(([memberList, activityRes, invList]) => {
        if (!active) return;
        setMembers(memberList);
        setEvents(activityRes.events);
        setInvitations(invList);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Could not load workspace details.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [client, workspaceId, isOwner, refreshKey]);

  async function handleInvite(event: FormEvent) {
    event.preventDefault();
    if (!client || !workspaceId) return;
    setError("");
    setNotice("");
    setLastToken("");
    try {
      const hours = Number(inviteHours);
      const res = await client.createInvitation(workspaceId, {
        email: inviteEmail,
        role: inviteRole,
        expiresInHours: Number.isFinite(hours) && hours > 0 ? hours : 72,
      });
      setLastToken(res.token);
      setInviteEmail("");
      setNotice(
        `Invitation created for ${res.invitation.email} (${res.invitation.role}). Copy the token below to share it.`,
      );
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create invitation.",
      );
    }
  }

  async function handleAccept(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const joined = await store.acceptInvitation?.(acceptToken);
      setAcceptToken("");
      if (joined) {
        setNotice(`Joined "${joined.name}" as ${joined.role}.`);
        close();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not accept invitation.",
      );
    }
  }

  async function handleCreateWorkspace(event: FormEvent) {
    event.preventDefault();
    if (!newWorkspaceName.trim()) return;
    setError("");
    setNotice("");
    try {
      const created = await store.createWorkspace?.(newWorkspaceName.trim());
      setNewWorkspaceName("");
      if (created) {
        setNotice(`Created workspace "${created.name}".`);
        close();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create workspace.",
      );
    }
  }

  if (!auth || auth.status !== "authenticated" || !workspaceId) {
    return <p>Sign in to manage workspaces.</p>;
  }

  const activeWorkspace = auth.workspaces.find((w) => w.id === workspaceId);

  return (
    <div className="workspace-panel">
      <p className="summary">
        <strong>{activeWorkspace?.name ?? "Workspace"}</strong> · Your role:{" "}
        <strong>{activeRole}</strong>
      </p>

      <div className="row" role="tablist" aria-label="Workspace settings">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "members"}
          className={tab === "members" ? "primary" : "secondary"}
          onClick={() => setTab("members")}
        >
          Members
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "activity"}
          className={tab === "activity" ? "primary" : "secondary"}
          onClick={() => setTab("activity")}
        >
          Activity ({events.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "workspaces"}
          className={tab === "workspaces" ? "primary" : "secondary"}
          onClick={() => setTab("workspaces")}
        >
          Join / Create
        </button>
      </div>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {tab === "members" && (
        <>
          <fieldset>
            <legend>Members ({members.length})</legend>
            {loading && <p>Loading…</p>}
            {members.map((member) => (
              <div className="member-row" key={member.userId}>
                <div>
                  <strong>{member.name}</strong>
                  <small>{member.email}</small>
                </div>
                {isOwner ? (
                  <div className="row">
                    <select
                      aria-label={`Role for ${member.email}`}
                      value={member.role}
                      onChange={async (e) => {
                        if (!client) return;
                        setError("");
                        try {
                          await client.updateMemberRole(
                            workspaceId,
                            member.userId,
                            { role: e.target.value as WorkspaceRoleDto },
                          );
                          reload();
                          await store.refreshWorkspaces?.();
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : "Could not update role.",
                          );
                        }
                      }}
                    >
                      <option value="owner">Owner</option>
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    {member.userId !== auth.user?.id && (
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          if (!client) return;
                          setError("");
                          try {
                            await client.removeMember(
                              workspaceId,
                              member.userId,
                            );
                            reload();
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Could not revoke membership.",
                            );
                          }
                        }}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="role-pill">{member.role}</span>
                )}
              </div>
            ))}
          </fieldset>

          {isOwner && (
            <fieldset>
              <legend>Invite collaborator</legend>
              <form onSubmit={handleInvite}>
                <label>
                  Collaborator email
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="teammate@example.com"
                  />
                </label>
                <div className="row">
                  <label>
                    Role
                    <select
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(e.target.value as WorkspaceRoleDto)
                      }
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                      <option value="owner">Owner</option>
                    </select>
                  </label>
                  <label>
                    Expires (hours)
                    <input
                      type="number"
                      min="1"
                      max="720"
                      value={inviteHours}
                      onChange={(e) => setInviteHours(e.target.value)}
                    />
                  </label>
                </div>
                <button type="submit" className="primary">
                  Create invitation
                </button>
              </form>

              {lastToken && (
                <label>
                  One-time invitation token
                  <input
                    type="text"
                    readOnly
                    value={lastToken}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </label>
              )}

              {invitations.length > 0 && (
                <div className="invite-list">
                  {invitations.map((inv) => (
                    <div className="member-row" key={inv.id}>
                      <div>
                        <strong>{inv.email}</strong>
                        <small>
                          {inv.role} · {inv.status}
                        </small>
                      </div>
                      {inv.status === "pending" && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={async () => {
                            if (!client) return;
                            try {
                              await client.revokeInvitation(
                                workspaceId,
                                inv.id,
                              );
                              reload();
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : "Could not revoke invitation.",
                              );
                            }
                          }}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </fieldset>
          )}
        </>
      )}

      {tab === "activity" && (
        <fieldset>
          <legend>Recent activity</legend>
          {events.length === 0 ? (
            <p>No recorded activity yet.</p>
          ) : (
            <ul className="activity-list">
              {events.map((ev) => (
                <li key={ev.id}>
                  <strong>{ev.action}</strong> — {ev.actorLabel}
                  <small>{new Date(ev.createdAt).toLocaleString()}</small>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}

      {tab === "workspaces" && (
        <>
          <fieldset>
            <legend>Accept invitation</legend>
            <form onSubmit={handleAccept}>
              <label>
                Invitation token
                <input
                  type="text"
                  required
                  value={acceptToken}
                  onChange={(e) => setAcceptToken(e.target.value)}
                  placeholder="Paste invitation token"
                />
              </label>
              <button type="submit" className="primary">
                Accept invitation
              </button>
            </form>
          </fieldset>

          <fieldset>
            <legend>Create new workspace</legend>
            <form onSubmit={handleCreateWorkspace}>
              <label>
                Workspace name
                <input
                  type="text"
                  required
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  placeholder="e.g. CompanyLens Team"
                />
              </label>
              <button type="submit" className="secondary">
                Create workspace
              </button>
            </form>
          </fieldset>
        </>
      )}
    </div>
  );
}
