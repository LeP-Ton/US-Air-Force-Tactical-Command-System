import type { ReactNode } from "react";
import type { CampaignEdge, CampaignNodeStatus, Vector2 } from "../domain/types";
import { useI18n } from "../i18n/I18n";

export interface NetworkNode {
  id: string;
  label: string;
  position: Vector2;
  status: CampaignNodeStatus;
  code?: string;
}

interface CampaignNetworkProps {
  nodes: readonly NetworkNode[];
  edges: readonly CampaignEdge[];
  selectedId?: string;
  onSelect: (id: string) => void;
  resources: ReactNode;
  preview: ReactNode;
}

export function CampaignNetwork({ nodes, edges, selectedId, onSelect, resources, preview }: CampaignNetworkProps) {
  const { copy } = useI18n();
  return <section className="campaign-screen">
    <div className="campaign-header">
      <div><span className="section-kicker">{copy.campaign.kicker}</span><h2>{copy.campaign.title}</h2></div>
      <div className="campaign-resources">{resources}</div>
    </div>
    <div className="campaign-content">
      <div className="campaign-graph" data-tutorial="mission-network">
        <svg viewBox="0 0 1000 600" preserveAspectRatio="none" aria-label={copy.campaign.graphLabel}>
          {edges.map((edge) => {
            const from = nodes.find((node) => node.id === edge.from);
            const to = nodes.find((node) => node.id === edge.to);
            return from && to ? <line key={edge.from + "-" + edge.to} x1={from.position.x} y1={from.position.y} x2={to.position.x} y2={to.position.y} /> : null;
          })}
        </svg>
        {nodes.map((node) => (
          <button key={node.id} className={`campaign-node node-${node.status.toLowerCase()} ${selectedId === node.id ? "selected" : ""}`}
            style={{ left: node.position.x / 10 + "%", top: node.position.y / 6 + "%" }}
            onClick={() => onSelect(node.id)}>
            <span>{node.code ?? node.id}</span>
            <strong>{node.label}</strong>
            <small>{copy.enums.campaignStatus[node.status]}</small>
          </button>
        ))}
      </div>
      <aside className="campaign-preview" data-tutorial="mission-assessment">{preview}</aside>
    </div>
  </section>;
}
