"""Regression tests for PDF calendar extraction; no live network required."""
import calendar
import unittest

import fitz

from update_lunch_menu import parse_days, parse_days_from_table


class LunchMenuTableTests(unittest.TestCase):
    def make_calendar(self, *, omit_dates_in_row=None, wrong_date=False):
        """Make a five-column ruled calendar with left-aligned weekday titles."""
        doc = fitz.open()
        page = doc.new_page(width=612, height=792)
        page.insert_text((70, 90), "January 2027", fontsize=20)
        left, top, col_width, header_height, row_height = 72, 140, 94, 20, 108
        weeks = [week for week in calendar.Calendar().monthdayscalendar(2027, 1) if any(week[:5])]
        for i in range(6):
            x = left + col_width * i
            page.draw_line((x, top), (x, top + header_height + len(weeks) * row_height), width=0.5)
        for y in [top, top + header_height] + [top + header_height + row_height * (i + 1) for i in range(len(weeks))]:
            page.draw_line((left, y), (left + 5 * col_width, y), width=0.5)
        for col, weekday in enumerate(calendar.day_name[:5]):
            page.insert_text((left + col * col_width + 5, top + 14), weekday, fontsize=11)
        meals = {
            1: "No School\nHappy New\nYear!",
            6: "Sausage, Egg, &\nCheese Biscuit\nHash Brown",
            7: "Chicken Strips\nMac & Cheese",
            15: "Pepperoni Pizza\nVeggie/Fruit",
            29: "Pepperoni Pizza\nVeggie/Fruit",
        }
        for row, week in enumerate(weeks):
            for col, day in enumerate(week[:5]):
                x = left + col * col_width + 5
                y = top + header_height + row * row_height + 11
                if not day:
                    continue
                if row != omit_dates_in_row:
                    label = 8 if wrong_date and day == 6 else day
                    page.insert_text((x, y), str(label), fontsize=9)
                for index, line in enumerate(meals.get(day, "Lunch").splitlines()):
                    # Wide text should stay in its own cell even when it falls
                    # beyond the midpoint of neighboring left-aligned headers.
                    page.insert_text((x, y + 17 + index * 14), line, fontsize=12)
        return doc

    def test_actual_grid_keeps_wide_text_in_its_cell(self):
        with self.make_calendar() as doc:
            days, month, year = parse_days(doc.tobytes())
        self.assertEqual((month, year), (1, 2027))
        self.assertEqual(len(days), 21)
        self.assertEqual(days["2027-01-01"], "No School\nHappy New\nYear!")
        self.assertEqual(days["2027-01-06"], "Sausage, Egg, &\nCheese Biscuit\nHash Brown")
        self.assertEqual(days["2027-01-07"], "Chicken Strips\nMac & Cheese")
        for day in (15, 29):
            self.assertEqual(days[f"2027-01-{day}"], "Pepperoni Pizza\nVeggie/Fruit")

    def test_missing_date_labels_still_read_by_calendar_position(self):
        with self.make_calendar(omit_dates_in_row=1) as doc:
            days = parse_days_from_table(doc[0], 1, 2027)
        self.assertIsNotNone(days)
        self.assertEqual(len(days), 21)
        self.assertEqual(days["2027-01-06"], "Sausage, Egg, &\nCheese Biscuit\nHash Brown")

    def test_mismatched_date_rejects_table(self):
        with self.make_calendar(wrong_date=True) as doc:
            self.assertIsNone(parse_days_from_table(doc[0], 1, 2027))

    def test_unruled_complete_text_falls_back(self):
        with fitz.open() as doc:
            page = doc.new_page(width=612, height=1000)
            page.insert_text((50, 50), "January 2027")
            y = 80
            for day in range(1, 32):
                if calendar.weekday(2027, 1, day) < 5:
                    page.insert_text((50, y), str(day))
                    page.insert_text((50, y + 16), "Lunch")
                    y += 36
            days, _, _ = parse_days(doc.tobytes())
        self.assertEqual(len(days), 21)
        self.assertEqual(days["2027-01-06"], "Lunch")

    def test_unruled_page_rejects_table(self):
        with fitz.open() as doc:
            page = doc.new_page()
            page.insert_text((50, 50), "January 2027")
            self.assertIsNone(parse_days_from_table(page, 1, 2027))


if __name__ == "__main__":
    unittest.main()
