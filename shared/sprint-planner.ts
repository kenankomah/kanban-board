import type {
  SprintProposalItemDto,
  SprintProposalValidationDto,
  WorkflowCategory,
} from "./contracts";

export type PlannerBoardSnapshot = {
  id: string;
  revision: number;
  columns: Array<{
    id: string;
    name: string;
    category: WorkflowCategory;
    tasks: Array<{
      id: string;
      key: string;
      title: string;
      priority: "low" | "medium" | "high" | "urgent";
      dependsOnTaskIds: string[];
    }>;
  }>;
};

/**
 * Validates a sprint proposal (or a user-approved subset of items) against a live board snapshot:
 * - Verifies all referenced columns, tasks, and dependency targets exist in the board or approved draft subset.
 * - Detects dependency cycles (3-color DFS) across combined existing + proposed dependencies.
 * - Computes a deterministic topological execution order (Kahn's algorithm) when acyclic.
 */
export function validateSprintProposal(
  items: SprintProposalItemDto[],
  board: PlannerBoardSnapshot,
  options?: {
    approvedItemIds?: string[];
    forbidDoneMoves?: boolean;
  },
): SprintProposalValidationDto {
  const errors: string[] = [];
  const approvedSet = options?.approvedItemIds
    ? new Set(options.approvedItemIds)
    : null;
  const activeItems = approvedSet
    ? items.filter((item) => approvedSet.has(item.itemId))
    : items;

  if (approvedSet) {
    const knownItemIds = new Set(items.map((item) => item.itemId));
    for (const id of approvedSet) {
      if (!knownItemIds.has(id)) {
        errors.push(`Unknown proposal item "${id}".`);
      }
    }
  }

  const columnById = new Map(board.columns.map((c) => [c.id, c]));
  const existingTaskById = new Map<
    string,
    { id: string; key: string; title: string; columnId: string }
  >();
  const nodeOrder = new Map<string, number>();
  let orderCounter = 0;

  for (const col of board.columns) {
    for (const task of col.tasks) {
      existingTaskById.set(task.id, {
        id: task.id,
        key: task.key,
        title: task.title,
        columnId: col.id,
      });
      nodeOrder.set(task.id, orderCounter++);
    }
  }

  // Track approved draft creations
  const approvedDraftKeys = new Set<string>();
  for (const item of activeItems) {
    if (item.kind === "create_task") {
      if (!item.draftKey) {
        errors.push(`Proposal item "${item.itemId}" is missing a draftKey.`);
        continue;
      }
      if (approvedDraftKeys.has(item.draftKey)) {
        errors.push(`Duplicate draftKey "${item.draftKey}" in proposal.`);
      }
      approvedDraftKeys.add(item.draftKey);
      nodeOrder.set(item.draftKey, orderCounter++);
    }
  }

  const nodeExists = (ref: string) =>
    existingTaskById.has(ref) || approvedDraftKeys.has(ref);

  // Build adjacency list: prereq -> dependents (for topological sort)
  // and task -> prereqs (for cycle reporting)
  const prereqsByNode = new Map<string, Set<string>>();
  const ensureNode = (id: string) => {
    if (!prereqsByNode.has(id)) prereqsByNode.set(id, new Set());
  };

  for (const col of board.columns) {
    for (const task of col.tasks) {
      ensureNode(task.id);
      for (const depId of task.dependsOnTaskIds) {
        if (existingTaskById.has(depId)) {
          ensureNode(depId);
          prereqsByNode.get(task.id)!.add(depId);
        }
      }
    }
  }

  for (const draftKey of approvedDraftKeys) {
    ensureNode(draftKey);
  }

  // Validate individual proposal items
  for (const item of activeItems) {
    if (item.kind === "create_task") {
      if (!item.targetColumnId || !columnById.has(item.targetColumnId)) {
        errors.push(
          `Proposed card "${item.after.title ?? item.itemId}" targets unknown column "${item.targetColumnId ?? ""}".`,
        );
      } else if (
        options?.forbidDoneMoves &&
        columnById.get(item.targetColumnId)?.category === "done"
      ) {
        errors.push(
          `Proposed card "${item.after.title ?? item.itemId}" cannot be created directly in a Done column.`,
        );
      }
      if (item.draftKey) {
        for (const depRef of item.dependsOnRefs ?? []) {
          if (depRef === item.draftKey) {
            errors.push(
              `Proposed card "${item.after.title ?? item.draftKey}" cannot depend on itself.`,
            );
          } else if (!nodeExists(depRef)) {
            errors.push(
              `Proposed card "${item.after.title ?? item.draftKey}" depends on missing or rejected task "${depRef}".`,
            );
          } else {
            ensureNode(depRef);
            prereqsByNode.get(item.draftKey)!.add(depRef);
          }
        }
      }
    } else if (item.kind === "move_task") {
      if (!item.taskId || !existingTaskById.has(item.taskId)) {
        errors.push(
          `Move item "${item.itemId}" references unknown task "${item.taskId ?? ""}".`,
        );
      }
      if (!item.targetColumnId || !columnById.has(item.targetColumnId)) {
        errors.push(
          `Move item "${item.itemId}" targets unknown column "${item.targetColumnId ?? ""}".`,
        );
      } else if (
        options?.forbidDoneMoves &&
        columnById.get(item.targetColumnId)?.category === "done"
      ) {
        errors.push(
          `Move item "${item.itemId}" cannot move a task directly into a Done column.`,
        );
      }
    } else if (item.kind === "update_priority") {
      if (!item.taskId || !existingTaskById.has(item.taskId)) {
        errors.push(
          `Priority item "${item.itemId}" references unknown task "${item.taskId ?? ""}".`,
        );
      }
      if (!item.after.priority) {
        errors.push(`Priority item "${item.itemId}" is missing a target priority.`);
      }
    } else if (item.kind === "add_dependency") {
      const subjectRef = item.taskId ?? item.draftKey ?? "";
      if (!subjectRef || !nodeExists(subjectRef)) {
        errors.push(
          `Dependency item "${item.itemId}" references missing or rejected task "${subjectRef}".`,
        );
        continue;
      }
      const deps = item.dependsOnRefs ?? [];
      if (deps.length === 0) {
        errors.push(
          `Dependency item "${item.itemId}" must specify at least one prerequisite.`,
        );
      }
      for (const depRef of deps) {
        if (depRef === subjectRef) {
          errors.push(
            `Task "${subjectRef}" cannot depend on itself.`,
          );
        } else if (!nodeExists(depRef)) {
          errors.push(
            `Dependency item "${item.itemId}" depends on missing or rejected task "${depRef}".`,
          );
        } else {
          ensureNode(subjectRef);
          ensureNode(depRef);
          prereqsByNode.get(subjectRef)!.add(depRef);
        }
      }
    }
  }

  // 3-color DFS cycle detection across prereqsByNode (edge: node -> prereq)
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const seenCycleKeys = new Set<string>();

  const sortedNodes = Array.from(prereqsByNode.keys()).sort(
    (a, b) => (nodeOrder.get(a) ?? 0) - (nodeOrder.get(b) ?? 0),
  );

  function dfs(node: string) {
    color.set(node, 1);
    stack.push(node);
    const deps = Array.from(prereqsByNode.get(node) ?? []).sort(
      (a, b) => (nodeOrder.get(a) ?? 0) - (nodeOrder.get(b) ?? 0),
    );
    for (const dep of deps) {
      const state = color.get(dep) ?? 0;
      if (state === 1) {
        const idx = stack.indexOf(dep);
        const cycle = [...stack.slice(idx), dep];
        const normalized = [...cycle.slice(0, -1)].sort().join("|");
        if (!seenCycleKeys.has(normalized)) {
          seenCycleKeys.add(normalized);
          cycles.push(cycle);
          errors.push(`Dependency cycle detected: ${cycle.join(" -> ")}.`);
        }
      } else if (state === 0) {
        dfs(dep);
      }
    }
    stack.pop();
    color.set(node, 2);
  }

  for (const node of sortedNodes) {
    if ((color.get(node) ?? 0) === 0) {
      dfs(node);
    }
  }

  // Deterministic Kahn's topological sort (prereq comes before dependent)
  const topologicalOrder: string[] = [];
  if (cycles.length === 0) {
    const inDegree = new Map<string, number>();
    const dependentsByPrereq = new Map<string, string[]>();
    for (const node of sortedNodes) {
      inDegree.set(node, 0);
      dependentsByPrereq.set(node, []);
    }
    for (const node of sortedNodes) {
      for (const dep of prereqsByNode.get(node) ?? []) {
        inDegree.set(node, (inDegree.get(node) ?? 0) + 1);
        dependentsByPrereq.get(dep)?.push(node);
      }
    }

    const ready = sortedNodes.filter((n) => (inDegree.get(n) ?? 0) === 0);
    while (ready.length > 0) {
      ready.sort((a, b) => (nodeOrder.get(a) ?? 0) - (nodeOrder.get(b) ?? 0));
      const current = ready.shift()!;
      topologicalOrder.push(current);
      for (const next of dependentsByPrereq.get(current) ?? []) {
        const deg = (inDegree.get(next) ?? 1) - 1;
        inDegree.set(next, deg);
        if (deg === 0) ready.push(next);
      }
    }
  }

  return {
    valid: errors.length === 0 && cycles.length === 0,
    errors,
    cycles,
    topologicalOrder,
  };
}
