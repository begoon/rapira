/** What the arrow keys give: КЛАВ returns one symbol, a terminal sends several. */
const ARROWS: Record<string, string> = { A: "↑", B: "↓", C: "→", D: "←" };

const KEY = /\x1b(?:\[[\d;]*[ -/]*([@-~])|O([A-Za-z]))|[^]/gu;

/** Split what a terminal sent into keys, one symbol each. Keys that have none, like F1, are left out. */
export function splitKeys(sent: string): string[] {
    const keys: string[] = [];
    for (const [text, csi, ss3] of sent.matchAll(KEY)) {
        const final = csi ?? ss3;
        if (final === undefined) keys.push(text === "\r" ? "\n" : text);
        else if (ARROWS[final]) keys.push(ARROWS[final]);
    }
    return keys;
}
