"""The public example must reflect real detector findings and a real DB query."""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_saved_walkthrough_matches_executable_recipe():
    spec = importlib.util.spec_from_file_location('support_recipe', ROOT / 'ui/public/recipe/build_training_batch.py')
    recipe = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(recipe)
    actual = recipe.build()
    saved = json.loads((ROOT / 'ui/src/support-results.json').read_text())
    assert actual == saved
    assert actual['manifest']['selected_keys'] == ['doc_001:0', 'doc_005:0']
    assert [r['pii_types'] for r in actual['rows']] == [[], ['EMAIL', 'PHONE'], ['SSN'], ['CREDIT_CARD'], [], ['EMAIL']]
    for row in actual['rows']:
        for finding in row['findings']:
            assert 0 <= finding['start'] < finding['end'] <= len(row['text'])
            assert row['text'][finding['start']:finding['end']].strip()
    assert 'text' not in actual['manifest']
    assert 'rows' not in actual['manifest']


def load_recipe():
    spec = importlib.util.spec_from_file_location('copy_recipe', ROOT / 'ui/public/recipe/build_training_batch.py')
    recipe = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(recipe)
    return recipe


def test_destination_contains_only_allowed_fields_and_preserves_other_text():
    recipe = load_recipe()
    result = recipe.build()
    originals = {row['asset_id']: row for row in result['rows']}
    assert len(result['destinations']['exclude']) == 2
    assert len(result['destinations']['remove']) == 6
    for policy, rows in result['destinations'].items():
        for row in rows:
            assert set(row) == {'asset_id', 'chunk_index', 'title', 'text'}
            assert not recipe.scan(row['text'], {'entities': recipe.ENTITIES})
            source = originals[row['asset_id']]
            expected = source['text']
            for finding in sorted(source['findings'], key=lambda f: f['start'], reverse=True):
                expected = expected[:finding['start']] + '[' + finding['type'] + ']' + expected[finding['end']:]
            assert row['text'] == expected
            assert row['text'].count('Customer:') == source['text'].count('Customer:')
            assert row['text'].count('Agent:') == source['text'].count('Agent:')


def test_failed_removal_blocks_copy(monkeypatch):
    from types import SimpleNamespace
    import pytest
    recipe = load_recipe()
    source = [{'asset_id': 'example', 'chunk_index': 0, 'title': 'Example', 'text': 'Email person@example.com'}]
    monkeypatch.setattr(recipe, 'scan_and_transform', lambda text, config: SimpleNamespace(text=text))
    with pytest.raises(ValueError, match='copy blocked'):
        recipe.prepare_copy(source, 'remove')
    with pytest.raises(ValueError, match='Unknown copy rule'):
        recipe.prepare_copy(source, 'invalid')
