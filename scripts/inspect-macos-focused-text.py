"""Supplement local OCR with declared crops of the same normalized screenshot."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
from unicodedata import normalize


def read_json(path: Path) -> tuple[dict, str]:
    with path.open('rb') as source:
        raw = source.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024:
        raise ValueError('The JSON input exceeds one MiB.')
    value = json.loads(raw.decode('utf-8'))
    if not isinstance(value, dict):
        raise ValueError('Expected a JSON object.')
    return value, sha256(raw).hexdigest()


def digest(path: Path) -> str:
    with path.open('rb') as source:
        checksum = sha256()
        for chunk in iter(lambda: source.read(64 * 1024), b''):
            checksum.update(chunk)
        return checksum.hexdigest()


def write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def text_key(text: str) -> str:
    return normalize('NFC', ' '.join(text.split()))


def overlaps(a: dict, b: dict) -> bool:
    width = min(a['x'] + a['width'], b['x'] + b['width']) - max(a['x'], b['x'])
    height = min(a['y'] + a['height'], b['y'] + b['height']) - max(a['y'], b['y'])
    smaller = min(a['width'] * a['height'], b['width'] * b['height'])
    return width > 0 and height > 0 and width * height >= smaller * .6


def retain_text(observations: list, projected: dict) -> None:
    label = text_key(projected['value'])
    if not label:
        return
    for index, original in enumerate(observations):
        if text_key(original['value']) == label and overlaps(original['bounds'], projected['bounds']):
            if projected['confidence'] > original['confidence']:
                observations[index] = {**original, 'confidence': projected['confidence']}
            return
    observations.append(projected)


def reconcile_text(original: list, focused: list) -> list:
    readings = [(text_key(item['value']), item['bounds']) for item in original + focused]
    resolved = list(original)
    ordered = sorted(focused, key=lambda item: (
        -item['confidence'], text_key(item['value']),
        *(item['bounds'][field] for field in ('y', 'x', 'height', 'width')), item['value'],
    ))
    for item in ordered:
        label = text_key(item['value'])
        if label and not any(label != whole and label in whole and overlaps(item['bounds'], bounds)
                             for whole, bounds in readings):
            matches = [line for line in original
                       if label == text_key(line['value']) and overlaps(line['bounds'], item['bounds'])]
            if len(matches) > 1:
                continue
            observed = item if matches else {**item, 'confidence': min(item['confidence'], 0.64)}
            retain_text(resolved, observed)
    return resolved


def project_bounds(rect: dict, crop: dict, width: int, height: int) -> dict:
    return {
        'x': (crop['x'] + crop['width'] * rect['x']) / width,
        'y': (crop['y'] + crop['height'] * rect['y']) / height,
        'width': crop['width'] * rect['width'] / width,
        'height': crop['height'] * rect['height'] / height,
    }


def validate_regions(plan: dict, width: int, height: int) -> None:
    scale, regions = plan['scale'], plan['regions']
    if type(scale) is not int or not 1 <= scale <= 4 or not isinstance(regions, list) or not 1 <= len(regions) <= 16:
        raise ValueError('Declare one to sixteen regions and an integer scale from one to four.')
    seen = set()
    budget = 0
    for region in regions:
        name = region['id']
        if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]{0,63}', name) or name.casefold() in seen:
            raise ValueError('Every region needs a distinct filename-safe id.')
        seen.add(name.casefold())
        x, y, w, h = (region[key] for key in ('x', 'y', 'width', 'height'))
        if any(type(value) is not int for value in (x, y, w, h)) or min(x, y) < 0 or min(w, h) < 1:
            raise ValueError('Region coordinates and dimensions must be bounded integers.')
        if x + w > width or y + h > height or max(w, h) * scale > 4096:
            raise ValueError('The region must fit inside the image and the scaled OCR limit.')
        budget += w * h * scale * scale
    if budget > 16_777_216:
        raise ValueError('The OCR plan exceeds the total scaled pixel budget.')


def inspect_regions(executable: Path, image: Path, inspection: Path, plan_path: Path, output: Path) -> None:
    base, original_ocr_sha256 = read_json(inspection)
    maximum_png_bytes = 24 * 1024 * 1024
    with image.open('rb') as source:
        original = source.read(maximum_png_bytes + 1)
    if (len(original) > maximum_png_bytes or base['format'] != 'macos-vision-srgb/1' or
            not base.get('language') or sha256(original).hexdigest() != base['pngSha256']):
        raise ValueError('The image must match the full-frame macOS OCR receipt.')
    header = original[:24]
    if header[:16] != b'\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR' or len(header) != 24:
        raise ValueError('Expected a normalized PNG.')
    width, height = struct.unpack('>II', header[16:24])
    if (width, height) != (base['width'], base['height']) or not 1 <= width <= 4096 or not 1 <= height <= 4096:
        raise ValueError('The screenshot dimensions do not match the full-frame receipt.')
    plan, plan_sha256 = read_json(plan_path)
    validate_regions(plan, width, height)
    output.mkdir(parents=True)
    snapshot = output / 'full-frame.png'
    snapshot.write_bytes(original)
    normalizer_sha256 = digest(executable)
    focused = []
    attachments = []
    scale = plan['scale']
    for region in plan['regions']:
        name = region['id']
        x, y, w, h = (region[key] for key in ('x', 'y', 'width', 'height'))
        crop, expanded, normalized, evidence = (
            output / f'{name}{suffix}' for suffix in ('-crop.png', '-expanded.png', '-srgb.png', '-ocr.json')
        )
        subprocess.run(['sips', '--cropOffset', str(y), str(x), '-c', str(h), str(w), snapshot, '--out', crop],
                       check=True, stdout=subprocess.DEVNULL, timeout=30)
        subprocess.run(['sips', '-z', str(h * scale), str(w * scale), crop, '--out', expanded],
                       check=True, stdout=subprocess.DEVNULL, timeout=30)
        subprocess.run([executable.resolve(), expanded, normalized, evidence, base['language']], check=True, timeout=60)
        observed, observed_sha256 = read_json(evidence)
        if ((observed['width'], observed['height']) != (w * scale, h * scale) or
                observed['sourceSha256'] != digest(expanded) or observed['pngSha256'] != digest(normalized)):
            raise ValueError('The focused OCR output does not match its crop.')
        for item in observed['text']:
            focused.append({**item, 'bounds': project_bounds(item['bounds'], region, width, height)})
        attachments.append({'region': region, 'cropSha256': digest(crop), 'expandedSha256': digest(expanded),
                            'normalizedSha256': digest(normalized), 'ocrSha256': observed_sha256,
                            'observation': evidence.name})
    if digest(executable) != normalizer_sha256:
        raise ValueError('The normalizer changed during focused OCR.')
    evidence = output / 'evidence.json'
    write_json(evidence, {key: base[key] for key in ('sourceSha256', 'pngSha256')} |
               {'state': plan['state'], 'mode': plan['mode'], 'text': reconcile_text(base['text'], focused)})
    write_json(output / 'receipt.json', {
        'sourceSha256': base['sourceSha256'], 'normalizedImageSha256': base['pngSha256'],
        'originalOcrSha256': original_ocr_sha256, 'normalizerSha256': normalizer_sha256,
        'regions': attachments, 'scale': scale, 'planSha256': plan_sha256, 'evidenceSha256': digest(evidence),
    })


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for argument in ('normalizer', 'image', 'inspection', 'plan', 'new_output_directory'):
        parser.add_argument(argument, type=Path)
    args = parser.parse_args()
    try:
        inspect_regions(args.normalizer, args.image, args.inspection, args.plan, args.new_output_directory)
    except (ValueError, KeyError, TypeError, AttributeError, OSError, subprocess.SubprocessError) as failure:
        sys.exit(f'Focused text inspection: {failure}')
