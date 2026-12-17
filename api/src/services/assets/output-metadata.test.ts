import { describe, expect, test } from 'vitest';
import { toSharpExif, toXmp } from './output-metadata.js';

describe('toSharpExif', () => {
	test('maps stored EXIF sections to formatted sharp IFD strings', () => {
		expect(
			toSharpExif({
				ifd0: { Copyright: '© Jane (Studio)', DateTime: '2024-05-01T12:34:56.000Z' },
				ifd1: { Compression: 6 },
				exif: { ExposureTime: 0.000125, FNumber: 2.8, MakerNote: { type: 'Buffer', data: [1] } },
				gps: { GPSLatitude: [48, 51, 23.8] },
				iptc: { copyright: 'IPTC' },
			}),
		).toEqual({
			IFD0: { Copyright: '© Jane (Studio) ()', DateTime: '2024:05:01 12:34:56' },
			IFD2: { ExposureTime: '125/1000000', FNumber: '2.8' },
			IFD3: { GPSLatitude: '48 51 23.8' },
		});
	});

	test('returns null without EXIF metadata', () => {
		expect(toSharpExif(null)).toBeNull();
		expect(toSharpExif({ iptc: { copyright: 'IPTC' } })).toBeNull();
	});
});

describe('toXmp', () => {
	test('maps IPTC to XMP, falling back to stored XMP values', () => {
		const xmp = toXmp({
			iptc: { copyright: '© Jane & Co', keywords: ['a', 'b'] },
			xmp: { rights: 'ignored', creator: 'Tom &amp; Jerry' },
		})!;

		expect(xmp).toContain(
			'<dc:rights><rdf:Alt><rdf:li xml:lang="x-default">© Jane &amp; Co</rdf:li></rdf:Alt></dc:rights>',
		);

		expect(xmp).toContain('<dc:subject><rdf:Bag><rdf:li>a</rdf:li><rdf:li>b</rdf:li></rdf:Bag></dc:subject>');
		expect(xmp).toContain('<dc:creator><rdf:Seq><rdf:li>Tom &amp; Jerry</rdf:li></rdf:Seq></dc:creator>');
		expect(xmp).not.toContain('ignored');
	});

	test('returns null without IPTC or XMP metadata', () => {
		expect(toXmp({ ifd0: { Make: 'Canon' } })).toBeNull();
	});
});
