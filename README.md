# Downtown North flood map (test version)

Shows which buildings in Downtown North, Palo Alto, San Francisquito Creek could reach, and what the creek is doing now.

**This is a study, not a warning system.** It isn't run or checked by the City, Valley Water or any other agency. In a storm, follow the City of Palo Alto and [AlertSCC](https://alertscc.org).

- `app/` is the website. Creek readings, forecasts and warnings load live from USGS, NOAA and the National Weather Service.
- `scripts/update_model.py` runs our creek model on the latest rain and writes `app/data/model.json`. GitHub runs it about three times an hour (`.github/workflows/site.yml`). The page hides our model when its last run is over 3 hours old.
- `scripts/update_stations.py` runs with it and writes `app/data/stations.json`, the last eight days at every creek, tide and rain station. The page adds NOAA's newest water readings itself every 5 minutes.
- `data/` holds this winter's readings and the trained model settings.

## Limits

- Neither NOAA's forecast nor our model has called a flood over 4,500 cfs ahead of time. The creek overflows near 6,700 cfs.
- Any one building can be wrong. The maps cover creek water only, not flooded storm drains or streets.

## Data

Streets and buildings in `app/data/map.json` are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the Open Database License. Addresses and lots: City of Palo Alto. Ground heights: USGS. Creek and weather: USGS, NOAA and Valley Water. Readings are provisional.
