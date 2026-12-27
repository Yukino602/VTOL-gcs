"""Checks how MAVLink messages are turned into the values the UI shows. No aircraft needed.

    python -m unittest discover tests
"""

import json
import math
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "backend"))
import telemetry  # noqa: E402

m = telemetry.mav_enums
ARMED = m.MAV_MODE_FLAG_SAFETY_ARMED


class TelemetryTest(unittest.TestCase):
    def setUp(self):
        self.link = telemetry.MavlinkLink()
        self.sent = []
        self.link._conn = mock.Mock()
        self.link._conn.mav.command_long_send = lambda *a: self.sent.append(a)
        self.tx = m.MAVLink(None, srcSystem=1, srcComponent=1)
        self.rx = m.MAVLink(None)

    def feed(self, name, *args, sender=(1, 1)):
        """Pack a real MAVLink packet, unpack it again and hand it to the backend."""
        self.tx.srcSystem, self.tx.srcComponent = sender
        packet = getattr(self.tx, f"{name}_encode")(*args).pack(self.tx)
        for msg in self.rx.parse_buffer(packet):
            self.link._handle(msg)
        return self.link.snapshot()

    def heartbeat(self, armed, sender=(1, 1)):
        return self.feed("heartbeat", m.MAV_TYPE_VTOL_TILTROTOR, m.MAV_AUTOPILOT_GENERIC,
                         ARMED if armed else 0, 0, 0, sender=sender)

    def ack(self, command, result=m.MAV_RESULT_ACCEPTED):
        return self.feed("command_ack", command, result)

    def work(self, *seconds):
        """Let the reader thread's command step run this long after now."""
        for s in seconds:
            self.link._work_on_command(time.monotonic() + s)

    def position(self, lat, lon, height=0.0):
        return self.feed("global_position_int", 0, int(lat * 1e7), int(lon * 1e7),
                         584_000, int(height * 1000), 0, 0, 0, 0)

    def texts(self):
        return [x["text"] for x in self.link.snapshot()["messages"]]

    def test_units(self):
        s = self.feed("attitude", 0, math.radians(10), math.radians(-5), math.radians(-90), 0, 0, 0)
        self.assertEqual(s["attitude"], {"roll": 10.0, "pitch": -5.0, "yaw": 270.0})
        s = self.feed("sys_status", 0, 0, 0, 0, 46300, 1590, 53, 0, 0, 0, 0, 0, 0)
        self.assertEqual(s["battery"], {"voltage": 46.3, "current": 15.9, "remaining": 53})
        s = self.feed("sys_status", 0, 0, 0, 0, 65535, -1, -1, 0, 0, 0, 0, 0, 0)
        self.assertEqual(s["battery"], {"voltage": None, "current": None, "remaining": None})

    def test_height_is_above_takeoff_not_sea_level(self):
        self.assertEqual(self.position(-35.3, 149.1, 40.0)["position"]["relative_alt"], 40.0)
        self.assertNotIn("alt", self.link.snapshot()["hud"])

    def test_each_tilt_servo_is_shown(self):
        s = self.feed("servo_output_raw", 0, 0, 1500, 1500, 1500, 2000, 1000, 1500, 1500, 0)
        self.assertEqual(s["servos"]["tilt_deg"], [90.0, 0.0])

    def test_failed_sensor_keeps_valid_json(self):
        self.feed("named_value_float", 0, b"temp_c", math.nan)
        self.feed("attitude", 0, math.nan, math.inf, 0, 0, 0, 0)
        s = self.feed("vfr_hud", math.nan, 5.0, 90, 50, 0, math.nan)
        json.dumps(s, allow_nan=False)
        self.assertIsNone(s["payload"]["temp_c"])

    def test_no_fix_is_not_a_place(self):
        s = self.position(0, 0)
        self.assertIsNone(s["position"]["lat"])
        self.assertIsNone(s["home"])

    def test_arming_marks_home_and_time(self):
        self.position(-35.0, 149.0)
        self.assertIsNone(self.heartbeat(False)["armed_at"])
        self.position(-35.1, 149.1)
        s = self.heartbeat(True)
        self.assertEqual(s["home"], {"lat": -35.1, "lon": 149.1, "from_takeoff": True})
        self.assertIsNotNone(s["armed_at"])
        self.assertEqual(self.position(-35.2, 149.2)["home"], s["home"])

    def test_started_mid_flight_does_not_pretend(self):
        s = self.heartbeat(True)
        self.assertIsNone(s["armed_at"])
        self.assertFalse(self.position(-35.0, 149.0)["home"]["from_takeoff"])

    def test_arming_missed_in_a_radio_gap_is_not_a_takeoff(self):
        self.position(-35.0, 149.0)
        self.heartbeat(False)
        self.link._last_seen["HEARTBEAT"] -= 60
        self.position(-35.1, 149.1)
        s = self.heartbeat(True)
        self.assertEqual(s["home"], {"lat": -35.0, "lon": 149.0, "from_takeoff": False})
        self.assertIsNone(s["armed_at"])

    def test_other_senders_are_ignored(self):
        self.assertFalse(self.heartbeat(False, sender=(255, 190))["link"]["connected"])
        self.heartbeat(True)
        for sender in [(2, 1), (1, 191)]:
            self.assertTrue(self.heartbeat(False, sender=sender)["armed"])
        s = self.feed("radio_status", 180, 255, 100, 40, 42, 0, 0, sender=(51, 68))
        self.assertEqual((s["radio"]["rssi"], s["radio"]["remrssi"]), (180, None))

    def test_lost_heartbeats_alone_do_not_lose_the_link(self):
        self.heartbeat(True)
        self.link._last_seen["HEARTBEAT"] -= 4
        self.assertTrue(self.position(-35.0, 149.0)["link"]["connected"])

    def test_command_repeats_then_reports_no_reply(self):
        self.link.send_command("rtl")
        self.work(0, 0.5, 1.1, 2.2, 3.3, 3.4)
        self.assertEqual([a[3] for a in self.sent], [0, 1, 2])
        self.assertEqual(self.link.snapshot()["command"]["status"], "no_reply")
        self.assertIn("Return home: no reply from the aircraft", self.texts())
        # A late reply still corrects the screen
        self.assertEqual(self.ack(m.MAV_CMD_NAV_RETURN_TO_LAUNCH)["command"]["status"], "accepted")

    def test_reply_stops_repeats(self):
        self.link.send_command("land")
        self.work(0)
        s = self.ack(m.MAV_CMD_NAV_LAND)
        self.work(1.1)
        self.assertEqual((len(self.sent), s["command"]["status"]), (1, "accepted"))

    def test_old_command_is_never_sent(self):
        self.link.send_command("arm")
        self.work(6)
        self.assertEqual((self.sent, self.link.snapshot()["command"]["status"]), ([], "failed"))

    def test_arm_reply_is_not_taken_for_disarm(self):
        self.heartbeat(True)
        self.link.send_command("arm")
        self.link.send_command("disarm")
        self.ack(m.MAV_CMD_COMPONENT_ARM_DISARM)  # late reply to "arm", before "disarm" went out
        self.work(0)
        self.ack(m.MAV_CMD_COMPONENT_ARM_DISARM)  # and again after it
        self.assertEqual(self.heartbeat(True)["command"]["status"], "sending")
        self.work(1.1)
        self.assertEqual([a[4] for a in self.sent], [0, 0])
        self.assertEqual(self.heartbeat(False)["command"]["status"], "accepted")

    def test_refused_disarm_is_shown(self):
        self.heartbeat(True)
        self.link.send_command("disarm")
        self.work(0)
        s = self.ack(m.MAV_CMD_COMPONENT_ARM_DISARM, m.MAV_RESULT_DENIED)
        self.assertEqual(s["command"]["status"], "denied")

    def test_full_disk_stops_recording_only(self):
        with tempfile.TemporaryDirectory() as folder:
            log = telemetry.FlightLog(Path(folder) / "x.tlog", self.link._recording_failed)
            real, log._file = log._file, mock.Mock(write=mock.Mock(side_effect=OSError("disk full")))
            real.close()
            log.write(b"a")
            log.write(b"b")
        self.assertEqual(self.texts(), ["Not recording: disk full"])

    def test_stream_request_replies_stay_out_of_the_feed(self):
        self.feed("command_ack", m.MAV_CMD_SET_MESSAGE_INTERVAL, m.MAV_RESULT_UNSUPPORTED)
        self.assertEqual(self.texts(), [])


if __name__ == "__main__":
    unittest.main()
