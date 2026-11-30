import React from "react";
import { ExternalLink, Globe } from "lucide-react";
import { GroundingSource } from "../types";

interface GroundingSourcesListProps {
  sources?: GroundingSource[];
}

function extractDisplayDomain(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, "");
  } catch {
    return uri;
  }
}

export const GroundingSourcesList: React.FC<GroundingSourcesListProps> = ({
  sources,
}) => {
  if (!sources || sources.length === 0) return null;

  return (
    <div
      aria-label="Fontes consultadas no Google Search"
      className="mt-3 pt-2.5 border-t border-[#E2E8F0] dark:border-[#26262B] space-y-2"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA]">
        <Globe className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
        <span>Fontes verificadas via Google Search</span>
        <span className="font-mono text-[10px] text-[#64748B] dark:text-[#71717A]">
          ({sources.length})
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {sources.map((source) => {
          const domain = extractDisplayDomain(source.uri);
          return (
            <a
              key={source.uri}
              href={source.uri}
              target="_blank"
              rel="noopener noreferrer"
              title={`${source.title} (${domain})`}
              className="group inline-flex items-center gap-1.5 max-w-full sm:max-w-[260px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/60 text-[11px] text-[#334155] dark:text-[#E4E4E7] hover:text-[#FF6B00] transition-colors"
            >
              <span className="truncate font-medium">{source.title}</span>
              <span className="text-[10px] text-[#94A3B8] dark:text-[#71717A] shrink-0 hidden sm:inline">
                · {domain}
              </span>
              <ExternalLink className="w-3 h-3 text-[#94A3B8] group-hover:text-[#FF6B00] shrink-0" />
            </a>
          );
        })}
      </div>
    </div>
  );
};
