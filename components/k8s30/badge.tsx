// The 30/30 badge: one SVG, shown on the hub and downloaded as a file. Plain
// colours, no web fonts, so the downloaded file looks the same anywhere.

const W = 600;
const H = 315;

function cells(): string {
  const out: string[] = [];
  for (let i = 0; i < 30; i++) {
    const x = 330 + (i % 6) * 40;
    const y = 72 + Math.floor(i / 6) * 40;
    out.push(`<rect x="${x}" y="${y}" width="32" height="32" rx="6" fill="#16a34a"/>`);
    out.push(
      `<path d="M${x + 9} ${y + 16.5}l5 5 9-10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  }
  return out.join('');
}

export function badgeSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="k8s30-badge-title">
<title id="k8s30-badge-title">30 Days of Kubernetes: Fix the Cluster, 30 of 30 solved</title>
<rect width="${W}" height="${H}" rx="20" fill="#0b1220"/>
<text x="36" y="66" fill="#94a3b8" font-family="ui-monospace, Menlo, monospace" font-size="15">$ kubectl get days</text>
<text x="36" y="128" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="34" font-weight="700">30 Days of</text>
<text x="36" y="170" fill="#f8fafc" font-family="system-ui, sans-serif" font-size="34" font-weight="700">Kubernetes</text>
<text x="36" y="206" fill="#86efac" font-family="system-ui, sans-serif" font-size="22" font-weight="600">Fix the Cluster</text>
<text x="36" y="262" fill="#f8fafc" font-family="ui-monospace, Menlo, monospace" font-size="26" font-weight="700">30/30</text>
<text x="36" y="288" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="14">devops-daily.com</text>
${cells()}
</svg>`;
}

export function K8s30Badge({ className }: { className?: string }) {
  // Static markup built here, not user input.
  return <div className={className} dangerouslySetInnerHTML={{ __html: badgeSvg() }} />;
}
