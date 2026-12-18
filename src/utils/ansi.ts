export interface AnsiSegment {
  text: string;
  color?: string;
  bold?: boolean;
  dim?: boolean;
}

// Cool-toned terminal palette (deliberately avoids muddy warm yellows)
const ANSI_COLORS: Record<number, string> = {
  30: "#64748B",
  31: "#F87171", // rose-red
  32: "#34D399", // emerald
  33: "#93C5FD", // cool ice-blue instead of warm yellow
  34: "#60A5FA", // sky blue
  35: "#C084FC", // violet
  36: "#22D3EE", // cyan
  37: "#E2E8F0", // slate-200
  90: "#64748B",
  91: "#FCA5A5",
  92: "#6EE7B7",
  93: "#BAE6FD",
  94: "#93C5FD",
  95: "#D8B4FE",
  96: "#67E8F9",
  97: "#F8FAFC",
};

const ANSI_RE = /\x1b\[([0-9;]*)m/g;
const STRIP_OTHER_ESC = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export function parseAnsi(input: string): AnsiSegment[] {
  const segments: AnsiSegment[] = [];
  let lastIndex = 0;
  let color: string | undefined;
  let bold = false;
  let dim = false;

  ANSI_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANSI_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      const chunk = input.slice(lastIndex, match.index).replace(STRIP_OTHER_ESC, "");
      if (chunk) segments.push({ text: chunk, color, bold, dim });
    }
    const codes = match[1] ? match[1].split(";").map(Number) : [0];
    for (const code of codes) {
      if (code === 0) {
        color = undefined;
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 39) {
        color = undefined;
      } else if (ANSI_COLORS[code]) {
        color = ANSI_COLORS[code];
      }
    }
    lastIndex = ANSI_RE.lastIndex;
  }

  if (lastIndex < input.length) {
    const rest = input.slice(lastIndex).replace(STRIP_OTHER_ESC, "");
    if (rest) segments.push({ text: rest, color, bold, dim });
  }

  if (segments.length === 0) {
    segments.push({ text: "" });
  }
  return segments;
}

export function stripAnsi(input: string): string {
  return input.replace(STRIP_OTHER_ESC, "");
}

export interface AnsiRun {
  url?: string;
  segments: AnsiSegment[];
}

const URL_RE = /https?:\/\/[^\s"'<>`()[\]{}]+/gi;

function trimTrailingPunctuation(url: string): string {
  return url.replace(/[.,;:!?]+$/, "");
}

/**
 * Parse ANSI codes AND detect URLs even when ANSI color/bold splits a URL
 * across multiple segments (e.g. `http://localhost:` + bold `5000` + `/`).
 */
export function parseAnsiWithLinks(input: string): AnsiRun[] {
  const segments = parseAnsi(input);
  const fullText = segments.map((s) => s.text).join("");

  const matches: Array<{ start: number; end: number; url: string }> = [];
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(fullText)) !== null) {
    const cleaned = trimTrailingPunctuation(m[0]);
    if (cleaned.length > 8) {
      matches.push({
        start: m.index,
        end: m.index + cleaned.length,
        url: cleaned,
      });
    }
  }

  if (matches.length === 0) {
    return [{ segments }];
  }

  // Split segments at every URL match boundary and tag with url
  const runs: AnsiRun[] = [];
  const pushSeg = (seg: AnsiSegment, url?: string) => {
    if (!seg.text) return;
    const last = runs[runs.length - 1];
    if (last && last.url === url) {
      last.segments.push(seg);
    } else {
      runs.push({ url, segments: [seg] });
    }
  };

  let segOffset = 0;
  let matchIdx = 0;

  for (const seg of segments) {
    const segStart = segOffset;
    const segEnd = segOffset + seg.text.length;
    let cursor = segStart;

    while (cursor < segEnd) {
      while (matchIdx < matches.length && matches[matchIdx].end <= cursor) {
        matchIdx++;
      }
      const curMatch = matches[matchIdx];
      if (!curMatch || curMatch.start >= segEnd) {
        // Rest of segment is plain text
        pushSeg({ ...seg, text: seg.text.slice(cursor - segStart) }, undefined);
        cursor = segEnd;
      } else if (cursor < curMatch.start) {
        // Plain text before match
        const cut = Math.min(curMatch.start, segEnd);
        pushSeg(
          { ...seg, text: seg.text.slice(cursor - segStart, cut - segStart) },
          undefined
        );
        cursor = cut;
      } else {
        // Inside match
        const cut = Math.min(curMatch.end, segEnd);
        pushSeg(
          { ...seg, text: seg.text.slice(cursor - segStart, cut - segStart) },
          curMatch.url
        );
        cursor = cut;
      }
    }

    segOffset = segEnd;
  }

  return runs.length > 0 ? runs : [{ segments }];
}
