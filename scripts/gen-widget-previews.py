#!/usr/bin/env python3
"""Regenerates the static widget-picker preview layouts (Android 12+ `previewLayout`) from the real widget layouts.

    python3 scripts/gen-widget-previews.py

The previews use fixed sizes and sample data; they are never shown on the home screen.
"""
import re
import pathlib

LAYOUT = pathlib.Path(__file__).resolve().parent.parent / 'android-res' / 'layout'
COMMENT = '<!-- Static widget-picker preview (Android 12+). Sample data only; never used on the home screen. -->'


def rd(name):
    return (LAYOUT / name).read_text(encoding='utf-8')


def base(name):
    s = rd(name)
    s = s.replace('android:id="@+id/rjw_root"', 'android:id="@+id/rjw_root"\n    android:background="@drawable/rj_widget_bg"', 1)
    s = re.sub(r'\n    <ImageView\n        android:id="@\+id/rjw_bg".*?/>\n', '\n', s, count=1, flags=re.S)
    return re.sub(r'<!--.*?-->', COMMENT, s, count=1, flags=re.S)


def set_text(s, vid, text):
    pat = re.compile(r'(android:id="@\+id/%s"[^>]*?android:text=")[^"]*(")' % re.escape(vid), re.S)
    assert pat.search(s), vid
    return pat.sub(lambda m: m.group(1) + text + m.group(2), s, count=1)


def fix_image(s, vid, w, h, src=None, background=None):
    """wrap_content bitmap views get a fixed size (and a stand-in picture) in the static preview."""
    pat = re.compile(r'(android:id="@\+id/%s"\s+)android:layout_width="[^"]*"(\s+)android:layout_height="[^"]*"' % re.escape(vid))
    assert pat.search(s), vid
    s = pat.sub(lambda m: f'{m.group(1)}android:layout_width="{w}"{m.group(2)}android:layout_height="{h}"', s, count=1)
    extra = ''
    if src:
        extra += f'\n                android:src="{src}"'
    if background:
        extra += f'\n                android:background="{background}"'
    return s.replace(f'android:id="@+id/{vid}"', f'android:id="@+id/{vid}"{extra}', 1)


ICON = '@mipmap/ic_launcher_round'

# Main
s = base('rj_widget_study.xml')
s = fix_image(s, 'rjw_s_avatar', '26dp', '26dp', ICON)
s = fix_image(s, 'rjw_s_bar', 'match_parent', '6dp', background='@drawable/rj_widget_preview_bar')
for vid, txt in (('rjw_s_streak', '🔥 68d'), ('rjw_s_time', '1h 23m'), ('rjw_s_goal', '2 / 3 Topics'), ('rjw_s_syllabus', '⏱ Total 200h 28m · 30% Syllabus')):
    s = set_text(s, vid, txt)
(LAYOUT / 'rj_widget_preview_study.xml').write_text(s, encoding='utf-8')

# Subject
s = base('rj_widget_subject.xml')
rows = [('Fundamental of Nursing', '62%', '38/61 · ⏱ 24h 10m', '✓ Vital signs'),
        ('Anatomy &amp; Physiology', '48%', '29/60 · ⏱ 18h 05m', '▶ Respiratory system'),
        ('Pharmacology', '91%', '55/60 · ⏱ 31h 40m', '↻ Drug classes')]
for i, (n, p, m, m2) in enumerate(rows, start=1):
    s = set_text(s, f'rjw_j_name{i}', n)
    s = set_text(s, f'rjw_j_pct{i}', p)
    s = set_text(s, f'rjw_j_meta{i}', m)
    s = set_text(s, f'rjw_j_meta2_{i}', m2)
    s = fix_image(s, f'rjw_j_logo{i}', '40dp', '40dp', ICON)
    s = fix_image(s, f'rjw_j_bar{i}', 'match_parent', '5dp', background='@drawable/rj_widget_preview_bar')
    pat = re.compile(r'(android:id="@\+id/rjw_j_row%d".*?)\n\s*android:visibility="gone"' % i, re.S)
    assert pat.search(s), i
    s = pat.sub(lambda m: m.group(1), s, count=1)
    pat2 = re.compile(r'(android:id="@\+id/rjw_j_meta2_%d".*?)\n\s*android:visibility="gone"' % i, re.S)
    s = pat2.sub(lambda m: m.group(1), s, count=1)
s = set_text(s, 'rjw_j_summary', '⏱ 200h 28m · 67% avg')
(LAYOUT / 'rj_widget_preview_subject.xml').write_text(s, encoding='utf-8')

# Exam
s = base('rj_widget_exam.xml')
s = fix_image(s, 'rjw_e_avatar', '22dp', '22dp', ICON)
for vid, txt in (('rjw_e_date', '21 Dec 2026'), ('rjw_e_title', 'Semester exam — Fundamentals'), ('rjw_e_pace', '⚡ Target: 3 topics / day'), ('rjw_e_days', '12 Days')):
    s = set_text(s, vid, txt)
(LAYOUT / 'rj_widget_preview_exam.xml').write_text(s, encoding='utf-8')

# Focus
s = base('rj_widget_focus.xml')
s = s.replace('android:id="@+id/rjw_f_btn_bg"', 'android:id="@+id/rjw_f_btn_bg"\n                android:background="@drawable/rj_widget_btn"', 1)
for vid, txt in (('rjw_f_streak', '🔥 68d'), ('rjw_f_timer', '1h 23m'), ('rjw_f_status', 'Today · total 200h 28m')):
    s = set_text(s, vid, txt)
(LAYOUT / 'rj_widget_preview_focus.xml').write_text(s, encoding='utf-8')
print('preview layouts regenerated')
