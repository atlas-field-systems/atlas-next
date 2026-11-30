import asyncio
import json
import os
from contextlib import asynccontextmanager
from enum import StrEnum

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

from runner import (
    discover,
    execute,
    load,
    parse_value,
    scenario_assets,
    setting_defaults,
)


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
            values = setting_defaults(load(name))
            self.settings[name] = values
            table.add_row(
                name, scenario_assets(name), settings_summary(values), "Unrun", key=name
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


class ScenarioStatus(StrEnum):
    CONFIGURING = ""
    STARTING = "Starting"
    RUNNING = "Running"
    STOPPING = "Stopping"
    PASSED = "Passed"
    FAILED = "Failed"
    STOPPED = "Stopped"
    CLOSED = "Closed"

    @property
    def can_stop(self):
        return self in (ScenarioStatus.STARTING, ScenarioStatus.RUNNING)

    @property
    def can_go_back(self):
        return self in (
            ScenarioStatus.CONFIGURING,
            ScenarioStatus.PASSED,
            ScenarioStatus.FAILED,
            ScenarioStatus.STOPPED,
        )


class ScenarioScreen(Screen):
    CSS = """
    #assets { height: 1fr; min-height: 3; }
    #log { height: 1fr; }
    #expectations { max-height: 6; overflow-y: auto; }
    """

    def __init__(self, name, values):
        super().__init__()
        self.scenario = name
        self.scenario_fn = load(name)
        self.defaults = setting_defaults(self.scenario_fn)
        self.values = values
        self.run_task: asyncio.Task[None] | None = None
        self.status = ScenarioStatus.CONFIGURING

    def compose(self) -> ComposeResult:
        yield Header()
        yield Label(self.scenario)
        with VerticalScroll(id="config"):
            for key, value in self.values.items():
                yield Label(key)
                yield Input(
                    value if isinstance(self.defaults[key], str) else json.dumps(value),
                    id="param-" + key,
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
        self.show_status(ScenarioStatus.CONFIGURING)
        self.show_connection(False)

    def show_status(self, status: ScenarioStatus):
        self.status = status
        board = status is not ScenarioStatus.CONFIGURING
        self.query_one("#config").display = not board
        self.query_one("#assets").display = board
        for widget in self.query(".board"):
            widget.display = board
        self.query_one("#status", Static).update(status.value)
        self.query_one("#stop", Button).disabled = not status.can_stop
        self.query_one("#back", Button).disabled = not status.can_go_back

    def show_connection(self, live):
        for key in ("core", "gateway", "ca"):
            self.query_one("#" + key).display = live

    def on_checkbox_changed(self, event: Checkbox.Changed):
        self.show_connection(event.value)

    @asynccontextmanager
    async def observe(self, operator, gateway):
        self.query_one(Log).write_line(f"Core {operator.url}  Gateway {gateway}")
        self.show_status(ScenarioStatus.RUNNING)
        operator.on_picture = self.picture
        operator.on_expect = self.expect

        yield

    def picture(self, picture):
        table = self.query_one(DataTable)
        selected = (
            table.coordinate_to_cell_key(table.cursor_coordinate).row_key
            if table.row_count
            else None
        )
        current = {asset["assetId"] for asset in picture["assets"]}
        for row_key in list(table.rows):
            if row_key.value not in current:
                table.remove_row(row_key)
        for asset in picture["assets"]:
            cells = (
                asset["assetId"],
                asset["description"]["type"],
                {True: "Yes", False: "No", None: "Unknown"}[asset["inContact"]],
                json.dumps(asset["reports"]),
            )
            asset_id = asset["assetId"]
            if asset_id not in table.rows:
                table.add_row(*cells, key=asset_id)
                continue
            row = table.get_row_index(asset_id)
            for column, (old, new) in enumerate(zip(table.get_row(asset_id), cells)):
                if old != new:
                    table.update_cell_at(
                        Coordinate(row, column), new, update_width=True
                    )
        if selected is not None and selected in table.rows:
            row = table.get_row_index(selected)
            if row != table.cursor_row:
                table.move_cursor(row=row)

    def expect(self, name, passed):
        widget = self.query_one("#expectations", Static)
        line = f"{'Passed' if passed else 'Failed'}: {name}"
        widget.update(f"{widget.content}\n{line}".strip())
        self.query_one(Log).write_line(line)

    def finish_scenario(self, task: asyncio.Task[None]):
        if self.status is ScenarioStatus.CLOSED:
            return
        try:
            task.result()
        except asyncio.CancelledError:
            status = ScenarioStatus.STOPPED
        except Exception as error:  # noqa: BLE001 - a Scenario failure belongs on the board
            self.query_one(Log).write_line(str(error) or type(error).__name__)
            status = ScenarioStatus.FAILED
        else:
            status = ScenarioStatus.PASSED
        self.query_one(Log).write_line(status.value)
        self.show_status(status)

    async def on_unmount(self):
        self.status = ScenarioStatus.CLOSED
        if self.run_task is not None:
            if not self.run_task.done() and not self.run_task.cancelling():
                self.run_task.cancel()
            await asyncio.gather(self.run_task, return_exceptions=True)

    def on_button_pressed(self, event: Button.Pressed):
        if event.button.id == "back" and self.status.can_go_back:
            result = self.status.value or None
            self.status = ScenarioStatus.CLOSED
            self.dismiss(result)
        elif event.button.id == "stop" and self.status.can_stop and self.run_task:
            if self.run_task.cancel():
                self.show_status(ScenarioStatus.STOPPING)
        elif event.button.id == "run" and self.status is ScenarioStatus.CONFIGURING:

            def field(key):
                return self.query_one("#" + key, Input).value

            try:
                values = {
                    k: parse_value(v)(field("param-" + k))
                    for k, v in self.defaults.items()
                }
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
            self.show_status(ScenarioStatus.STARTING)
            self.run_task = asyncio.create_task(
                execute(
                    self.scenario_fn, self.values, *connection, observe=self.observe
                )
            )
            # Report cancellation even if the coroutine never starts.
            self.run_task.add_done_callback(self.finish_scenario)


if __name__ == "__main__":
    Simulator().run()
