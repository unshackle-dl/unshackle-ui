export function toggleEpisodeGroup(selected: string[], codes: string[]): string[] {
	const picked = new Set(selected);
	return codes.length > 0 && codes.every((code) => picked.has(code))
		? [...picked].filter((code) => !codes.includes(code))
		: [...new Set([...selected, ...codes])];
}
