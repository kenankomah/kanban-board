"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  ActivityEventDto,
  AgentScopeDto,
  AgentTokenDto,
  InvitationDto,
  MemberDto,
  WorkspaceRoleDto,
} from "../../shared/contracts";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";

const ALL_AGENT_SCOPES: Array<{
  scope: AgentScopeDto;
  label: string;
  writerOnly?: boolean;
}> = [
  { scope: "board:read", label: "Read boards" },
  { scope: "task:read", label: "Read tasks & dependencies" },
  { scope: "task:claim", label: "Claim tasks", writerOnly: true },
  { scope: "task:comment", label: "Add comments", writerOnly: true },
  {
    scope: "task:submit_review",
    label: "Submit for review",
    writerOnly: true,
  },
  {
    scope: "task:write",
    label: "Create / update / move tasks (non-Done)",
    writerOnly: true,
  },
];

export function WorkspacePanel({ close }: { close: () => void }) {
  const store = useWorkspaceActions();
  const { auth } = useWorkspace();
  const client = store.apiClient;
  const workspaceId = auth?.activeWorkspaceId ?? null;
  const activeRole = auth?.activeRole ?? null;
  const isOwner = activeRole === "owner";
  const canWrite = activeRole === "owner" || activeRole === "editor";

  const [tab, setTab] = useState<
    "members" | "agents" | "activity" | "workspaces"
  >("members");
  const [members, setMembers] = useState<MemberDto[]>([]);
  const [invitations, setInvitations] = useState<InvitationDto[]>([]);
  const [agentTokens, setAgentTokens] = useState<AgentTokenDto[]>([]);
  const [events, setEvents] = useState<ActivityEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRoleDto>("editor");
  const [inviteHours, setInviteHours] = useState("72");
  const [lastToken, setLastToken] = useState("");

  const [agentTokenName, setAgentTokenName] = useState("Cursor Coding Agent");
  const [agentTokenDays, setAgentTokenDays] = useState("30");
  const [agentScopes, setAgentScopes] = useState<AgentScopeDto[]>(
    canWrite
      ? [
          "board:read",
          "task:read",
          "task:claim",
          "task:comment",
          "task:submit_review",
          "task:write",
        ]
      : ["board:read", "task:read"],
  );
  const [lastAgentToken, setLastAgentToken] = useState("");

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
      client.listAgentTokens(workspaceId),
    ] as const;

    Promise.all(promises)
      .then(([memberList, activityRes, invList, tokenList]) => {
        if (!active) return;
        setMembers(memberList);
        setEvents(activityRes.events);
        setInvitations(invList);
        setAgentTokens(tokenList);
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

  async function handleCreateAgentToken(event: FormEvent) {
    event.preventDefault();
    if (!client || !workspaceId) return;
    const allowedScopes = agentScopes.filter((scope) => {
      const meta = ALL_AGENT_SCOPES.find((item) => item.scope === scope);
      return !meta?.writerOnly || canWrite;
    });
    if (allowedScopes.length === 0) {
      setError("Select at least one token scope.");
      return;
    }

    setError("");
    setNotice("");
    setLastAgentToken("");
    try {
      const days = Number(agentTokenDays);
      const res = await client.createAgentToken(workspaceId, {
        name: agentTokenName.trim(),
        scopes: allowedScopes,
        expiresInDays: Number.isFinite(days) && days > 0 ? days : 30,
      });
      setLastAgentToken(res.token);
      setNotice(
        `Created agent token "${res.agentToken.name}" (${res.agentToken.tokenPrefix}…). Copy it now — it will not be shown again.`,
      );
      reload();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create agent token.",
      );
    }
  }

  function toggleScope(scope: AgentScopeDto) {
    setAgentScopes((prev) =>
      prev.includes(scope)
        ? prev.filter((item) => item !== scope)
        : [...prev, scope],
    );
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
  const availableScopes = ALL_AGENT_SCOPES.filter(
    (item) => !item.writerOnly || canWrite,
  );
  const mcpConfigSnippet = lastAgentToken
    ? JSON.stringify(
        {
          mcpServers: {
            "agentlane-kanban": {
              command: "node",
              args: ["<path-to-repo>/mcp/dist/index.js"],
              env: {
                KANBAN_API_URL: client?.getBaseUrl() ?? "http://127.0.0.1:4000",
                KANBAN_AGENT_TOKEN: lastAgentToken,
              },
            },
          },
        },
        null,
        2,
      )
    : "";

  return (
    <div className="flex flex-col gap-3">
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
          aria-selected={tab === "agents"}
          className={tab === "agents" ? "primary" : "secondary"}
          onClick={() => setTab("agents")}
        >
          Agent tokens ({agentTokens.filter((t) => !t.revokedAt).length})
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
              <form className="gap-3" onSubmit={handleInvite}>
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

      {tab === "agents" && (
        <>
          <fieldset>
            <legend>Mint MCP agent token</legend>
            <p className="summary">
              Scoped tokens let coding agents (Cursor, Claude Code, Codex) talk
              to AgentLane over standard MCP stdio. Agents can submit work to Review
              but can never move cards to Done.
            </p>
            <form className="gap-3" onSubmit={handleCreateAgentToken}>
              <div className="row">
                <label>
                  Token name
                  <input
                    type="text"
                    required
                    value={agentTokenName}
                    onChange={(e) => setAgentTokenName(e.target.value)}
                    placeholder="e.g. Cursor Coding Agent"
                  />
                </label>
                <label>
                  Expires (days)
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={agentTokenDays}
                    onChange={(e) => setAgentTokenDays(e.target.value)}
                  />
                </label>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-1.5">
                {availableScopes.map((item) => (
                  <label className="check" key={item.scope}>
                    <input
                      type="checkbox"
                      checked={agentScopes.includes(item.scope)}
                      onChange={() => toggleScope(item.scope)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
              <button type="submit" className="primary">
                Create agent token
              </button>
            </form>

            {lastAgentToken && (
              <>
                <label>
                  One-time agent token
                  <input
                    type="text"
                    readOnly
                    value={lastAgentToken}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </label>
                <div>
                  <small>MCP stdio config snippet (Cursor / Claude):</small>
                  <pre className="mx-0 mt-1.5 mb-0 overflow-x-auto rounded-lg border border-solid border-line bg-paper px-3 py-2.5 font-mono text-[0.78rem] leading-[1.4] font-normal whitespace-pre">
                    {mcpConfigSnippet}
                  </pre>
                </div>
              </>
            )}
          </fieldset>

          <fieldset>
            <legend>Workspace agent tokens ({agentTokens.length})</legend>
            {agentTokens.length === 0 ? (
              <p>No agent tokens minted yet.</p>
            ) : (
              agentTokens.map((tok) => (
                <div className="member-row" key={tok.id}>
                  <div>
                    <strong>{tok.name}</strong> ({tok.tokenPrefix}…)
                    <small>
                      {tok.scopes.join(", ")} ·{" "}
                      {tok.revokedAt
                        ? "Revoked"
                        : tok.lastUsedAt
                          ? `Last used ${new Date(tok.lastUsedAt).toLocaleString()}`
                          : "Never used"}
                    </small>
                  </div>
                  {!tok.revokedAt &&
                    (isOwner || tok.userId === auth.user?.id) && (
                      <button
                        type="button"
                        className="danger"
                        onClick={async () => {
                          if (!client) return;
                          setError("");
                          try {
                            await client.revokeAgentToken(workspaceId, tok.id);
                            setNotice(`Revoked agent token "${tok.name}".`);
                            reload();
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : "Could not revoke agent token.",
                            );
                          }
                        }}
                      >
                        Revoke
                      </button>
                    )}
                </div>
              ))
            )}
          </fieldset>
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
                  <span
                    className={
                      ev.actorType === "agent"
                        ? "badge badge-inferred"
                        : "badge"
                    }
                  >
                    {ev.actorType === "agent" ? "agent" : "human"}
                  </span>{" "}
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
            <form className="gap-3" onSubmit={handleAccept}>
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
            <form className="gap-3" onSubmit={handleCreateWorkspace}>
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

          {isOwner &&
            auth?.workspaces.find((w) => w.id === workspaceId)?.slug ===
              "demo-local" && (
              <fieldset>
                <legend>Demo sandbox</legend>
                <p className="summary">
                  Restore the isolated local demo workspace back to its starter
                  boards without affecting any other workspace.
                </p>
                <button
                  type="button"
                  className="danger"
                  onClick={async () => {
                    if (!client) return;
                    setError("");
                    setNotice("");
                    try {
                      const res = await client.resetDemoWorkspace();
                      await store.refreshWorkspaces?.();
                      setNotice(
                        `Demo workspace "${res.workspaceSlug}" reset with ${res.seededBoards} starter boards.`,
                      );
                    } catch (err) {
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Could not reset demo workspace.",
                      );
                    }
                  }}
                >
                  Reset demo workspace
                </button>
              </fieldset>
            )}
        </>
      )}
    </div>
  );
}
