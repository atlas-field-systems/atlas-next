"""Flag simulator tests that replace the HTTP method on a locally constructed Operator."""

import ast
import sys
from pathlib import Path


class Check(ast.NodeVisitor):
    def __init__(self):
        self.constructors = set()
        self.instances = set()
        self.lines = []

    def visit_Module(self, node):
        # Pytest calls functions after the module has finished importing.
        for statement in node.body:
            if isinstance(statement, ast.ImportFrom):
                self.visit_ImportFrom(statement)
        self.generic_visit(node)

    def visit_FunctionDef(self, node):
        outer_instances = self.instances
        outer_constructors = self.constructors
        self.instances = outer_instances.copy()
        self.constructors = outer_constructors.copy()
        for arg in (*node.args.posonlyargs, *node.args.args, *node.args.kwonlyargs):
            self.instances.discard(arg.arg)
            self.constructors.discard(arg.arg)
        self.generic_visit(node)
        self.instances = outer_instances
        self.constructors = outer_constructors

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ImportFrom(self, node):
        for name in node.names:
            alias = name.asname or name.name
            self.instances.discard(alias)
            if node.module == "operator_client" and name.name == "Operator":
                self.constructors.add(alias)
            else:
                self.constructors.discard(alias)

    def assignment(self, targets, value):
        creates_operator = (
            isinstance(value, ast.Call)
            and isinstance(value.func, ast.Name)
            and value.func.id in self.constructors
        )
        for target in targets:
            if isinstance(target, ast.Name):
                if creates_operator:
                    self.instances.add(target.id)
                else:
                    self.instances.discard(target.id)
            elif (
                isinstance(target, ast.Attribute)
                and target.attr == "request"
                and isinstance(target.value, ast.Name)
                and target.value.id in self.instances
            ):
                self.lines.append(target.lineno)

    def visit_Assign(self, node):
        self.assignment(node.targets, node.value)

    def visit_AnnAssign(self, node):
        if node.value is not None:
            self.assignment([node.target], node.value)


def check(path):
    tree = ast.parse(path.read_text(), filename=str(path))
    visitor = Check()
    visitor.visit(tree)
    for line in visitor.lines:
        print(
            f"{path}:{line}: use the real Core API instead of replacing Operator.request"
        )
    return bool(visitor.lines)


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1] / "simulations"
    paths = map(Path, sys.argv[1:]) if sys.argv[1:] else root.glob("**/test_*.py")
    failures = sum(check(path) for path in paths if ".venv" not in path.parts)
    sys.exit(bool(failures))
