"""Gauges, thresholds and coordinates for San Francisquito Creek.

Sources: USGS site 11164500; NOAA NWPS gauge SFCC1 (flood categories);
SFCJPA Contrail portal (Waverley / Pope-Chaucer capacity levels, read 2026-12-30);
Valley Water sensor list (rain gauges).
"""

USGS_SITE = "11164500"  # San Francisquito Creek at Stanford, 37.4 sq mi upstream

# NOAA flood categories at the Stanford gauge: (stage ft, flow cfs)
NOAA_STAGES = {
    "action": (11.0, 4500),
    "minor": (12.0, 5000),
    "moderate": (12.8, 5400),
    "major": (13.5, 5800),
}

# Creek depth sensors beside / below Downtown North, in downstream order.
# "full" = water level at the elevation of the road.
CREEK_SENSORS = {
    "WAVC1": dict(name="Waverley St", lat=37.451, lon=-122.167, half=16.0, warn=20.0, full=28.0),
    "CHJC1": dict(name="Pope-Chaucer bridge", lat=37.456547, lon=-122.153601, half=13.0, warn=16.5, full=24.0),
}

# Valley Water rain gauges in or on the rim of the upper watershed.
RAIN_GAUGES = {
    "6148": dict(name="Windy Hill", lat=37.358, lon=-122.240),
    "6149": dict(name="Wunderlich", lat=37.4022, lon=-122.242),
    "6150": dict(name="Huddart Park", lat=37.4397, lon=-122.289),
    "6146": dict(name="Los Trancos", lat=37.3265, lon=-122.181),
    "6142": dict(name="Trappers Trail", lat=37.3461, lon=-122.181),
    "6147": dict(name="Westwind", lat=37.3657, lon=-122.159),
}

# Known gauge failures: near-zero readings while every neighbour logged inches.
RAIN_OUTAGES = [("6149", "2022-10-01", "2023-01-03"), ("6150", "2022-10-01", "2023-01-03")]

# Upstream creek gauges (flow in cfs). Together they carry nearly all the water that reaches Stanford.
UPSTREAM = {"SHJC1": "Bear Creek at Sand Hill Rd", "LTQC1": "Los Trancos Creek at Arastradero Rd", "SVHC1": "Searsville Lake"}

# Rain gauges in and around the watershed on the Iowa State archive (accumulators, 15 min to 1 h)
HADS_RAIN = ["HUDC1", "WNDC1", "WUNC1", "LTPC1", "TTLC1", "WBXC1", "LAHC1", "PUGC1", "LOAC1", "LALC1", "SSUC1", "DLRC1",
             "ENFC1", "FCMC1", "YKSC1", "PAAC1", "RWCC1", "CAXC1"]
# Daily rain gauges (NOAA GHCN-Daily, includes CoCoRaHS volunteers)
DAILY_RAIN = ["USC00049792", "USC00048273", "USC00047339", "USC00046646", "USC00040850", "USC00047807", "US1CASM0009",
              "US1CASM0022", "US1CASM0005", "US1CASM0025", "US1CASM0037", "US1CASM0045", "US1CASC0041", "US1CASC0028",
              "US1CASC0017", "US1CASC0014", "US1CASC0064"]
# Creeks that share the same ridge or foothills, 15-min flow since 1987
NEIGHBOR_CREEKS = {"11166000": "Matadero", "11162500": "Pescadero", "11162570": "San Gregorio"}
