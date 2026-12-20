import runpy
from pathlib import Path
import unittest


tool = runpy.run_path(Path(__file__).with_name('inspect-macos-focused-text.py'))


class FocusedTextTests(unittest.TestCase):
    def test_upgrades_only_the_same_visible_label(self):
        box = {'x': .2, 'y': .3, 'width': .15, 'height': .06}
        observations = [{'value': 'Wrong label', 'confidence': .95, 'bounds': box},
                        {'value': 'Field label', 'confidence': .5, 'bounds': box}]
        tool['retain_text'](observations, {'value': 'Field label', 'confidence': .99, 'bounds': box})
        self.assertEqual([(item['value'], item['confidence']) for item in observations],
                         [('Wrong label', .95), ('Field label', .99)])

    def test_a_cropped_fragment_cannot_promote_an_incomplete_caption(self):
        line = {'x': .2, 'y': .3, 'width': .5, 'height': .06}
        fragment = {'x': .48, 'y': .3, 'width': .22, 'height': .06}
        clipped = {'value': 'Continue', 'confidence': .99, 'bounds': fragment}
        for confidence in (.95, .64):
            with self.subTest(confidence=confidence):
                observations = [
                    {'value': 'Do Not Continue', 'confidence': confidence, 'bounds': line},
                    {'value': 'Continue', 'confidence': .5, 'bounds': fragment},
                ]
                self.assertEqual(tool['reconcile_text'](observations, [clipped]), observations)

    def test_fragment_reconciliation_is_independent_of_crop_order(self):
        line = {'x': .2, 'y': .3, 'width': .5, 'height': .06}
        fragment = {'x': .48, 'y': .3, 'width': .22, 'height': .06}
        whole = {'value': 'Do Not Continue', 'confidence': .95, 'bounds': line}
        clipped = {'value': 'Continue', 'confidence': .99, 'bounds': fragment}
        second = {**clipped, 'bounds': {**fragment, 'y': .6}}
        for crops in ((clipped, whole, second), (whole, second, clipped)):
            with self.subTest(crops=crops):
                self.assertCountEqual(tool['reconcile_text']([], list(crops)), [{**whole, 'confidence': .64}, {**second, 'confidence': .64}])

    def test_shifted_crops_keep_the_same_possible_anchors_in_either_order(self):
        def entry(x, confidence):
            return {'value': 'Label', 'confidence': confidence,
                    'bounds': {'x': x, 'y': .3, 'width': .1, 'height': .05}}

        original, middle, right = entry(.1, .8), entry(.135, .9), entry(.17, .95)
        expected = [entry(.1, .9), entry(.17, .64)]
        for crops in ([middle, right], [right, middle]):
            with self.subTest(crops=crops):
                self.assertEqual(tool['reconcile_text']([original], crops), expected)

    def test_crop_overlapping_two_original_labels_cannot_confirm_either(self):
        left = {'value': 'Label', 'confidence': .4,
                'bounds': {'x': .1, 'y': .3, 'width': .08, 'height': .06}}
        right = {**left, 'confidence': .5, 'bounds': {**left['bounds'], 'x': .18, 'width': .065}}
        crop = {**left, 'confidence': .99, 'bounds': {**left['bounds'], 'x': .12, 'width': .125}}
        for original in ([left, right], [right, left]):
            self.assertEqual(tool['reconcile_text'](original, [crop]), original)

    def test_broad_crop_cannot_erase_original_text(self):
        first = {'x': .2, 'y': .3, 'width': .1, 'height': .05}
        original = [{'value': 'Cancel', 'confidence': .95, 'bounds': first}]
        broad = {'value': 'Cancel Continue', 'confidence': .9, 'bounds': {**first, 'width': .3}}
        self.assertCountEqual(tool['reconcile_text'](original, [broad]), [*original, {**broad, 'confidence': .64}])

    def test_crop_only_text_cannot_confirm_a_complete_label(self):
        bounds = {'x': .4, 'y': .3, 'width': .2, 'height': .06}
        crop = {'value': 'Continue', 'confidence': .99, 'bounds': bounds}
        observation, = tool['reconcile_text']([], [crop])
        self.assertEqual(observation['value'], 'Continue')
        self.assertLess(observation['confidence'], .65)
        whole = {**crop, 'confidence': .4}
        self.assertEqual(tool['reconcile_text']([whole], [crop]), [crop])

    def test_keeps_the_same_label_in_distinct_regions(self):
        first = {'x': .1, 'y': .3, 'width': .1, 'height': .06}
        second = {**first, 'x': .8}
        observations = [{'value': 'Continue', 'confidence': .9, 'bounds': first}]
        tool['retain_text'](observations, {'value': 'Continue', 'confidence': .99, 'bounds': second})
        self.assertEqual(len(observations), 2)

    def test_properties_stay_in_the_original_screenshot_coordinate_space(self):
        local = {'x': .25, 'y': .5, 'width': .5, 'height': .5}
        crop = {'x': 100, 'y': 100, 'width': 200, 'height': 100}
        self.assertEqual(tool['project_bounds'](local, crop, 500, 1000),
                         {'x': .3, 'y': .15, 'width': .2, 'height': .05})

    def test_rejects_a_crop_that_does_not_fit(self):
        plan = {'scale': 2, 'regions': [{'id': 'caption', 'x': 0, 'y': 10, 'width': 11, 'height': 3}]}
        with self.assertRaisesRegex(ValueError, 'region must fit'):
            tool['validate_regions'](plan, 10, 14)

    def test_rejects_case_insensitive_collisions(self):
        first = {'id': 'Label', 'x': 0, 'y': 0, 'width': 3, 'height': 3}
        plan = {'scale': 2, 'regions': [first, {**first, 'id': 'label'}]}
        with self.assertRaisesRegex(ValueError, 'distinct filename-safe id'):
            tool['validate_regions'](plan, 10, 14)


if __name__ == '__main__':
    unittest.main()
