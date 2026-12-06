export const LEARNING_AGG_KEY = "vcc_ext_learning_agg_v1";
export const LEARNED_RULES_KEY = "vcc_ext_learned_rules_v1";

export interface LearningAggStore {
  areaCounts: Record<string, number>;
  budgetBuckets: Record<string, number>;
  bedroomCounts: Record<string, number>;
  phraseCounts: Record<string, number>;
  correctionSamples: Array<{
    snippet: string;
    predicted: string;
    actual: string;
    agentName?: string;
    at: number;
  }>;
  totalTenantPostsSeen: number;
  updatedAt: string;
}

export interface StoredLearnedRules {
  agentKeywords: string[];
  tenantKeywords: string[];
  ownerKeywords: string[];
  hotSearchPhrases: string[];
  topDemand: Array<{ label: string; count: number; kind: "area" | "budget" | "phrase" }>;
  updatedAt: string;
}
