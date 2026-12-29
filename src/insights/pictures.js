// How each model is drawn, by the key it has in insights.py. A model missing here still shows its sentence and
// "How sure is this?", so a new one needs no layout work. A module exports the picture as its default, and may export
// `Sure`, its own tables of scores, which go inside the fold.
import * as destinations from './pictures/destinations'
import * as embeddings from './pictures/embeddings'
import * as learnedPhases from './pictures/learnedPhases'
import * as novelty from './pictures/novelty'
import * as phases from './pictures/phases'
import * as placeTypes from './pictures/placeTypes'
import * as routine from './pictures/routine'
import * as settling from './pictures/settling'
import * as transport from './pictures/transport'

export const PICTURES = {
  loc_novelty: novelty,
  loc_routine: routine,
  loc_phase_rule: phases,
  loc_phases: learnedPhases,
  loc_transport: transport,
  loc_settling: settling,
  loc_destinations: destinations,
  loc_embeddings: embeddings,
  loc_place_types: placeTypes,
}
