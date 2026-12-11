"""Synthetic support-data recipe. Python 3.12 recommended.

pip install datafog-core==0.5.0b3 lancedb==0.41.0
python build_training_batch.py

Runs Core detection and a real local LanceDB selection; writes the resulting conversations.
Pass --demo-output PATH to regenerate the interactive demo's saved results.
"""
import argparse
import importlib.metadata
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import lancedb
import pyarrow as pa
from datafog_core import scan, scan_and_transform

ENTITIES = ['EMAIL', 'PHONE', 'SSN', 'CREDIT_CARD']
# Fictional conversations from one expense-management product.
# Contact details use reserved example domains and fictional phone numbers.
SAMPLES = [
    ('Duplicate expenses after reconnecting a bank', "Customer: I reconnected our bank this morning and now last week's expenses appear twice. Some have already been approved. Do I need to delete them and start over?\nAgent: Do both copies say Posted, or does one say Pending?\nCustomer: One is Pending. The approved copy says Posted and still has the receipt attached.\nAgent: Keep the approved copy. The pending entries are temporary; they'll disappear when the bank finishes updating. You don't need to upload the receipts again.\nCustomer: The update just finished and the duplicates are gone. The approvals are still there."),
    ('A missing receipt export', "Customer: Our accountant needs the receipts for last month, but the download only contains a spreadsheet. I've tried exporting twice.\nAgent: Did you choose Export expenses or Download receipts? They produce separate files.\nCustomer: Export expenses. I assumed that included the attachments. Could you send the steps to morgan.lee@example.com? If we need to walk through it, my number is (202) 555-0147.\nAgent: Open the same expense list, keep your date filter, then choose Download receipts. That creates a ZIP file with the attachments.\nCustomer: Got it. The ZIP has the receipts we were missing."),
    ('A contractor tax form will not submit', "Customer: I'm finishing my contractor profile, but the tax form keeps saying my details don't match. I've checked the name twice.\nAgent: Which field is marked when you try to submit? Please don't paste the form or your tax number here.\nCustomer: The tax number field. I entered 123-45-6789. Is it rejecting the dashes?\nAgent: Please enter that only in the secure tax form. The form accepts dashes. Check whether you've selected Individual or Business; that determines which type of tax number it expects.\nCustomer: It was set to Business. I changed it to Individual and the form went through."),
    ('Two charges after changing plans', "Customer: We upgraded yesterday and I see two charges on the card. Did we get billed for both plans?\nAgent: Are both charges completed, or is one still pending?\nCustomer: The smaller one is pending. The card is 4111 1111 1111 1111, if that helps you find it.\nAgent: Please don't share the full card number in chat. I can check the billing history from your account. The completed charge is the plan upgrade; the pending amount is a temporary authorization, not a second invoice.\nCustomer: That explains it. There's only one new invoice on the billing page."),
    ('Employee codes lose their leading zeros', "Customer: Our expense export changes employee code 0042 to 42. Payroll can't match those rows. Is the export removing the zeros?\nAgent: Let's check the file before the spreadsheet opens it. Open the CSV in a text editor and look at that employee code.\nCustomer: It still says 0042 in the file. It only changes when I open it in the spreadsheet.\nAgent: The spreadsheet is treating the code as a number. Import the CSV instead of opening it directly, and set the employee-code column to Text before loading it.\nCustomer: That preserved the zeros. Payroll accepted the file without us changing the codes by hand."),
    ('An invitation opens the wrong account', "Customer: I accepted an invitation to our new workspace, but it keeps opening my old one. Signing out and back in didn't help.\nAgent: Was the invitation sent to the same email address you're signing in with?\nCustomer: The invitation went to casey.chen@example.com. My browser was signing me in with a different work account.\nAgent: Open the invitation in a private window and sign in with the invited address. That avoids reusing the other account's session.\nCustomer: I'm in the right workspace now. The expense reports are all there."),
]

def prepare_copy(rows, policy):
    if policy not in ('exclude', 'remove'):
        raise ValueError('Unknown copy rule')
    output = []
    for row in rows:
        findings = scan(row['text'], {'entities': ENTITIES})
        if findings and policy == 'exclude':
            continue
        text = row['text']
        if policy == 'remove':
            text = scan_and_transform(text, {'transform': {'entities': ENTITIES, 'default': {'strategy': 'redact'}}}).text
        if scan(text, {'entities': ENTITIES}):
            raise ValueError('Personal information remains; copy blocked')
        output.append({key: row[key] for key in ('asset_id', 'chunk_index', 'title')} | {'text': text})
    return output


def build():
    rows = []
    for i, (title, text) in enumerate(SAMPLES, 1):
        findings = scan(text, {'entities': ENTITIES})
        rows.append({'asset_id': f'doc_{i:03}', 'chunk_index': 0, 'title': title, 'text': text,
                     'has_pii': bool(findings), 'pii_types': sorted({f.entity_type for f in findings}),
                     'findings': [{'type': f.entity_type, 'start': f.codepoint_range.start,
                                   'end': f.codepoint_range.end} for f in findings]})
    with TemporaryDirectory(prefix='support-training-') as directory:
        db = lancedb.connect(directory)
        schema = pa.schema([('asset_id', pa.string()), ('chunk_index', pa.int64()), ('title', pa.string()),
                            ('text', pa.string()), ('has_pii', pa.bool_()), ('pii_types', pa.list_(pa.string()))])
        table = db.create_table('support_training', [{k: v for k, v in r.items() if k != 'findings'} for r in rows], schema=schema)
        selected = table.search().where('has_pii = false').limit(len(rows)).to_list()
        destinations = {}
        for policy in ('exclude', 'remove'):
            output = prepare_copy(rows, policy)
            destination_db = lancedb.connect(str(Path(directory) / ('destination_' + policy)))
            destination = destination_db.create_table('conversations', output)
            destinations[policy] = destination.to_arrow().sort_by('asset_id').to_pylist()
        manifest = {'dataset': 'synthetic-support-v3', 'synthetic': True, 'table_name': 'support_training',
                    'source_version': table.version, 'filter': 'has_pii = false', 'entities': ENTITIES,
                    'versions': {p: importlib.metadata.version(p) for p in ['datafog-core', 'lancedb']},
                    'selected_keys': sorted(f"{r['asset_id']}:{r['chunk_index']}" for r in selected)}
    return {'rows': rows, 'manifest': manifest, 'destinations': destinations}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--demo-output', type=Path)
    parser.add_argument('--policy', choices=['exclude', 'remove'], default='exclude')
    args = parser.parse_args()
    result = build()
    if args.demo_output:
        args.demo_output.write_text(json.dumps(result, indent=2) + '\n')
    else:
        output = result['destinations'][args.policy]
        Path('copied-conversations.json').write_text(json.dumps({'synthetic': True, 'policy': args.policy, 'rows': output}, indent=2) + '\n')
        print(f"Copied {len(output)} of {len(result['rows'])} conversations. Saved copied-conversations.json")
