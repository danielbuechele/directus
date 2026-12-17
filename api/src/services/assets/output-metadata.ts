import type { File } from '@directus/types';
import { escape, unescape } from 'lodash-es';

type Metadata = NonNullable<File['metadata']>;

const EXIF_SECTIONS = { ifd0: 'IFD0', exif: 'IFD2', gps: 'IFD3' } as const;

/**
 * Convert the EXIF sections of the stored file metadata (already filtered by FILE_METADATA_ALLOW_LIST)
 * to the string key/value pairs sharp's `withExif()` expects. libvips parses these strings back into the
 * tag's EXIF type and takes care of dimensions, orientation and resolution itself.
 */
export function toSharpExif(metadata: Metadata | null | undefined): Record<string, Record<string, string>> | null {
	const result: Record<string, Record<string, string>> = {};

	for (const [section, ifd] of Object.entries(EXIF_SECTIONS)) {
		const tags = metadata?.[section];

		if (!tags || typeof tags !== 'object') continue;

		for (const [tag, value] of Object.entries(tags)) {
			const formatted = formatExifValue(tag, value);

			if (formatted === null) continue;

			result[ifd] ??= {};
			result[ifd][tag] = formatted;
		}
	}

	return Object.keys(result).length > 0 ? result : null;
}

function formatExifValue(tag: string, value: unknown): string | null {
	if (typeof value === 'number') return formatNumber(value);

	if (Array.isArray(value)) {
		return value.length > 0 && value.every((v) => typeof v === 'number') ? value.map(formatNumber).join(' ') : null;
	}

	if (typeof value !== 'string' || value === '') return null;

	// exif-reader parses dates as if the local EXIF time was UTC, so the ISO string holds the original digits
	if (tag.startsWith('DateTime') && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
		return `${value.slice(0, 10).replaceAll('-', ':')} ${value.slice(11, 19)}`;
	}

	// libvips strips a trailing " (…)" from string values, as that's the suffix it adds when reading them
	return value.endsWith(')') ? `${value} ()` : value;
}

function formatNumber(value: number): string {
	// libvips stores decimals with a denominator of 1000, which would turn e.g. an exposure time of 1/8000 into 0
	if (!Number.isInteger(value) && Math.abs(value) < 1) return `${Math.round(value * 1e6)}/1000000`;

	return String(value);
}

// IPTC Core mapping of the stored IPTC and XMP fields: [XMP property, RDF container, IPTC key, XMP key]
const XMP_PROPERTIES = [
	['dc:title', 'Alt', null, 'title'],
	['dc:description', 'Alt', 'caption', 'description'],
	['dc:rights', 'Alt', 'copyright', 'rights'],
	['dc:creator', 'Seq', 'byline', 'creator'],
	['dc:subject', 'Bag', 'keywords', 'subject'],
	['photoshop:Headline', null, 'headline', null],
	['photoshop:Credit', null, 'credit', null],
	['photoshop:AuthorsPosition', null, 'bylineTitle', null],
	['photoshop:CaptionWriter', null, 'captionWriter', null],
	['photoshop:Category', null, 'category', null],
	['photoshop:DateCreated', null, 'dateCreated', null],
] as const;

/**
 * Build an XMP packet from the stored IPTC and XMP metadata (already filtered by FILE_METADATA_ALLOW_LIST).
 * sharp can't write IPTC-IIM, but XMP is supported for all output formats.
 */
export function toXmp(metadata: Metadata | null | undefined): string | null {
	const iptc = metadata?.['iptc'] ?? {};
	const xmp = metadata?.['xmp'] ?? {};

	const properties = XMP_PROPERTIES.map(([name, container, iptcKey, xmpKey]) => {
		let values = iptcKey ? toList(iptc[iptcKey]) : [];

		// parseXmp stores the raw XML text, so entities are decoded before being escaped again
		if (values.length === 0 && xmpKey) values = toList(xmp[xmpKey]).map(unescape);

		if (values.length === 0) return null;

		if (name === 'photoshop:DateCreated') values = [values[0]!.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')];

		if (container === null) return `<${name}>${escape(values[0])}</${name}>`;

		const items = container === 'Alt' ? [values[0]!] : values;
		const lang = container === 'Alt' ? ' xml:lang="x-default"' : '';

		return `<${name}><rdf:${container}>${items.map((v) => `<rdf:li${lang}>${escape(v)}</rdf:li>`).join('')}</rdf:${container}></${name}>`;
	}).filter(Boolean);

	if (properties.length === 0) return null;

	return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/">
${properties.join('\n')}
</rdf:Description>
</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}

function toList(value: unknown): string[] {
	const values = Array.isArray(value) ? value : [value];

	return values.filter((v) => v != null && v !== '').map(String);
}
