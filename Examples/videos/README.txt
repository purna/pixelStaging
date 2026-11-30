REFERENCE VIDEO LIBRARY
=======================

Drop reference clips in this folder. The studio automatically loads a clip
for a scene when it is named after the scene id:

  pulp_fiction_diner.mp4
  godfather_restaurant.mp4
  reservoir_dogs_table.mp4
  citizen_kane_boarding.mp4
  jurassic_park_trex.mp4
  twelve_angry_men_jury.mp4
  vertigo_bell_tower.mp4
  shining_gold_room.mp4
  goodfellas_copacabana.mp4
  parasite_living_room.mp4

Supported probes: .mp4, .webm, .mov, .m4v, .ogg

You can also map custom filenames in videos/index.json:

{
  "pulp_fiction_diner": "Pulp Fiction - Diner.mp4",
  "reservoir_dogs_table": "reservoir_dogs_opening.mp4"
}

Any scene left unmapped still falls back to <scene-id>.mp4, then the
standby slate. Use the "Remove Video" button in the reference monitor to
clear a loaded clip without deleting the file.
