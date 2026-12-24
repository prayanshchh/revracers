PASS = "PASS"
WARN = "WARN"
FAIL = "FAIL"
INFO = "INFO"
SKIP = "SKIP"
NAME_WIDTH = 50


class Section:
    def __init__(self, title):
        self.title = title
        self.items = []

    def add(self, status, name, value, note=""):
        self.items.append((status, name, str(value), note))


class Report:
    def __init__(self, title):
        self.title = title
        self.sections = []

    def section(self, title):
        self.sections.append(Section(title))
        return self.sections[-1]

    def count(self, status):
        return sum(item[0] == status for section in self.sections for item in section.items)

    def rows(self):
        return [
            {"section": section.title, "status": status, "check": name, "value": value, "note": note}
            for section in self.sections
            for status, name, value, note in section.items
        ]

    def print(self, quiet):
        print(self.title)
        for section in self.sections:
            shown = [item for item in section.items if not quiet or item[0] in (FAIL, WARN)]
            if not shown:
                continue
            print(f"\n{section.title}")
            for status, name, value, note in shown:
                print(f"  {status}  {name:<{NAME_WIDTH}} {value}" + (f"   [{note}]" if note else ""))
        failed = self.count(FAIL)
        print(f"\n{self.count(PASS)} pass, {self.count(WARN)} warn, {failed} fail, {self.count(SKIP)} skipped")
        for status in (FAIL, WARN):
            for section in self.sections:
                for item in section.items:
                    if item[0] == status:
                        print(f"  {status}  {section.title.split('.')[0]}: {item[1]}: {item[2]}")
        print("RESULT: FAIL" if failed else "RESULT: PASS")
        return failed
