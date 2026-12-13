import { agentIconSvg } from "../icons/agents";
import type { AgentRef } from "../data/types";
import { escapeHtml } from "./ProjectMeta";

export function renderAgentBadge(agent: AgentRef): string {
  return `<span class="agent" title="${escapeHtml(agent.name)}">${agentIconSvg(agent.iconKey)}${escapeHtml(agent.name)}</span>`;
}
