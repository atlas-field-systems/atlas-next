import asyncio
import inspect
import json
import os
from contextlib import asynccontextmanager

from textual.app import App, ComposeResult
from textual.containers import VerticalScroll
from textual.coordinate import Coordinate
from textual.screen import Screen
from textual.widgets import (
    Button,
    Checkbox,
    DataTable,
    Footer,
    Header,
    Input,
    Label,
    Log,
    Static,
)

from runner import discover, execute, load, parse_value

ASSETS = {
    "asset_types": "rover, sensor",
    "command_overrides": "2 quadcopters",
    "fixed_wing": "fixed-wing, quadcopter",
    "contact": "quadcopter",
    "flight": "quadcopter",
    "movement": "quadcopter",
    "pause_cancel": "quadcopter",
    "reconnect": "rover",
    "refusal": "quadcopter",
    "registration": "quadcopter",
    "reorder": "quadcopter",
}


def settings_summary(values):
    return ", ".join(f"{key}={json.dumps(value)}" for key, value in values.items())


class Simulator(App):
    TITLE = "Atlas Simulator"

    def compose(self) -> ComposeResult:
        yield Header()
        yield DataTable(id="scenarios", cursor_type="row")
        yield Footer()

    def on_mount(self):
        table = self.query_one("#scenarios", DataTable)
        table.add_columns("Scenario", "Assets", "Settings", "Last result")
        self.settings = {}
        for name in discover():
            params = list(inspect.signature(load(name)).parameters.values())[1:]
            values = {p.name: p.default for p in params}
            self.settings[name] = values
            table.add_row(
                name, ASSETS.get(name, ""), settings_summary(values), "Unrun", key=name
            )
        table.focus()

    def on_data_table_row_selected(self, event: DataTable.RowSelected):
        name = str(event.row_key.value)
        table = event.data_table
        row = table.get_row_index(name)

        def finished(result):
            if result:
                table.update_cell_at(Coordinate(row, 3), result)
            summary = settings_summary(self.settings[name])
            table.update_cell_at(Coordinate(row, 2), summary)

        self.push_screen(ScenarioScreen(name, self.settings[name]), finished)


class ScenarioScreen(Screen):
    CSS = """
    #assets { height: 1fr; min-height: 3; }
    #log { height: 1fr; }
    #expectations { max-height: 6; overflow-y: auto; }
    """

    def __init__(self, name, values):
        super().__init__()
        self.scenario = name
        self.values = values
        self.run_task = None
        self.result = None
        self.closing = False

    def compose(self) -> ComposeResult:
        yield Header()
        yield Label(self.scenario)
        with VerticalScroll(id="config"):
            for key, value in self.values.items():
                yield Label(key)
                yield Input(
                    value if isinstance(value, str) else json.dumps(value), id=key
                )
            yield Checkbox("Use live Core and gateway (default: throwaway)", id="live")
            for name, hint in [
                ("core", "Core HTTPS URL"),
                ("gateway", "Gateway WebSocket URL"),
                ("ca", "CA certificate (optional)"),
            ]:
                yield Input(id=name, placeholder=hint)
            yield Button("Run", id="run")
        yield DataTable(id="assets")
        yield Label("Expectations", classes="board")
        yield Static("", id="expectations", markup=False, classes="board")
        yield Label("Run log", classes="board")
        yield Log(id="log", classes="board")
        yield Static("", id="status", markup=False)
        yield Button("Stop", id="stop", classes="board")
        yield Button("Back", id="back")

    def on_mount(self):
        self.query_one(DataTable).add_columns("Asset ID", "Type", "Contact", "Reports")
        self.show_board(False)
        self.show_connection(False)

    def show_board(self, running):
        self.query_one("#config").display = not running
        self.query_one("#assets").display = running
        for widget in self.query(".board"):
            widget.display = running

    def show_connection(self, live):
        for key in ("core", "gateway", "ca"):
            self.query_one("#" + key).display = live

    def on_checkbox_changed(self, event: Checkbox.Changed):
        self.show_connection(event.value)

    @asynccontextmanager
    async def observe(self, operator, gateway):
        self.query_one(Log).write_line(f"Core {operator.url}  Gateway {gateway}")
        self.query_one("#status", Static).update("Running")
        operator.on_picture = self.picture
        operator.on_expect = self.expect

        async def refresh():
            while True:
                await asyncio.sleep(0.5)
                try:
                    await operator.picture()
                except OSError as error:
                    self.query_one(Log).write_line(f"Core picture unavailable: {error}")

        polling = asyncio.create_task(refresh())
        try:
            yield
        finally:
            polling.cancel()
            await asyncio.gather(polling, return_exceptions=True)

    def picture(self, picture):
        table = self.query_one(DataTable)
        table.clear()
        for asset in picture["assets"]:
            table.add_row(
                asset["assetId"],
                asset["description"]["type"],
                "Yes" if asset["inContact"] else "No",
                json.dumps(asset["reports"]),
            )

    def expect(self, name, passed):
        widget = self.query_one("#expectations", Static)
        line = f"{'Passed' if passed else 'Failed'}: {name}"
        widget.update(f"{widget.content}\n{line}".strip())
        self.query_one(Log).write_line(line)

    async def run_scenario(self, connection):
        try:
            await execute(
                load(self.scenario), self.values, *connection, observe=self.observe
            )
            self.result = "Passed"
        except asyncio.CancelledError:
            self.result = "Stopped"
        except Exception as error:  # noqa: BLE001 - a Scenario failure belongs on the board
            self.query_one(Log).write_line(str(error) or type(error).__name__)
            self.result = "Failed"
        if self.closing:
            return
        self.query_one(Log).write_line(self.result)
        self.query_one("#status", Static).update(self.result)
        self.query_one("#stop", Button).disabled = True
        self.query_one("#back", Button).disabled = False

    async def on_unmount(self):
        self.closing = True
        if self.run_task and not self.run_task.done():
            self.run_task.cancel()
            await self.run_task

    def on_button_pressed(self, event: Button.Pressed):
        if event.button.id == "back":
            self.dismiss(self.result)
        elif event.button.id == "stop" and self.run_task:
            event.button.disabled = True
            self.run_task.cancel()
        elif event.button.id == "run":

            def field(key):
                return self.query_one("#" + key, Input).value

            try:
                values = {k: parse_value(v)(field(k)) for k, v in self.values.items()}
                connection = []
                if self.query_one(Checkbox).value:
                    if not field("core") or not field("gateway"):
                        raise ValueError("Enter both live endpoints")
                    connection = [
                        field("core"),
                        field("gateway"),
                        field("ca") or None,
                        os.getenv("ATLAS_GATEWAY_SECRET", ""),
                    ]
            except ValueError as error:
                self.query_one("#status", Static).update(str(error))
                return
            self.values.update(values)
            self.show_board(True)
            self.query_one("#back", Button).disabled = True
            self.query_one("#status", Static).update("Starting")
            self.run_task = asyncio.create_task(self.run_scenario(connection))


if __name__ == "__main__":
    Simulator().run()
