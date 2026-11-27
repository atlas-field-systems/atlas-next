import asyncio
from urllib.parse import urlsplit

from pytest import raises
from textual.widgets import DataTable, Input, Log, Static

from scenario import core, gateway
from tui import Simulator


def test_scenario_catalog():
    async def check():
        async with Simulator().run_test() as pilot:
            table = pilot.app.screen.query_one("#scenarios", DataTable)
            assert table.get_row("registration") == [
                "registration",
                "quadcopter",
                'expected_type="quadcopter"',
                "Unrun",
            ]

    asyncio.run(check())


def test_edit_and_run_registration():

    async def check():
        async with Simulator().run_test(size=(100, 34)) as pilot:
            table = pilot.app.screen.query_one("#scenarios", DataTable)
            table.move_cursor(row=table.get_row_index("registration"))
            await pilot.press("enter")
            await pilot.pause()
            pilot.app.screen.query_one("#param-expected_type", Input).value = "sensor"
            await pilot.click("#run")
            async with asyncio.timeout(20):
                while "Failed" not in str(
                    pilot.app.screen.query_one("#status", Static).content
                ):
                    await pilot.pause(0.05)
            assert (
                pilot.app.screen.query_one("#assets", DataTable).get_row_at(0)[1]
                == "quadcopter"
            )
            assert "new sensor registered" in str(
                pilot.app.screen.query_one("#expectations", Static).content
            )
            await pilot.click("#back")
            assert table.get_row("registration")[2:] == [
                'expected_type="sensor"',
                "Failed",
            ]

    asyncio.run(check())


def test_stop_closes_throwaway_endpoints():

    async def check():
        async with Simulator().run_test(size=(100, 34)) as pilot:
            table = pilot.app.screen.query_one(DataTable)
            table.move_cursor(row=table.get_row_index("fixed_wing"))
            await pilot.press("enter")
            await pilot.click("#run")
            screen = pilot.app.screen
            async with asyncio.timeout(20):
                while screen.query_one("#assets", DataTable).row_count < 2:
                    await pilot.pause(0.02)
            _, core, _, gateway = screen.query_one(Log).lines[0].split()
            await pilot.click("#stop")
            async with asyncio.timeout(10):
                while screen.query_one("#status", Static).content != "Stopped":
                    await pilot.pause(0.02)
            for endpoint in (core, gateway):
                with raises(ConnectionRefusedError):
                    await asyncio.open_connection("127.0.0.1", urlsplit(endpoint).port)

    asyncio.run(check())


def test_live_registration(tmp_path):

    async def check():
        async with (
            core(tmp_path) as url,
            gateway(tmp_path, url) as link,
            Simulator().run_test(size=(100, 40)) as pilot,
        ):
            table = pilot.app.screen.query_one(DataTable)
            table.move_cursor(row=table.get_row_index("registration"))
            await pilot.press("enter")
            await pilot.click("#live")
            screen = pilot.app.screen
            for key, value in [
                ("core", url),
                ("gateway", link),
                ("ca", str(tmp_path / "cert.pem")),
            ]:
                screen.query_one("#" + key, Input).value = value
            await pilot.click("#run")
            async with asyncio.timeout(20):
                while screen.query_one("#status", Static).content != "Passed":
                    await pilot.pause(0.05)
            assert url in screen.query_one(Log).lines[0]
            assert "Passed: new quadcopter registered" in str(
                screen.query_one("#expectations", Static).content
            )

    asyncio.run(check())
