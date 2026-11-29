//! The playtest bots (plan M2.6), modeled on ethblockdigger's `src/sim/policies`. A bot reads the
//! game as the previous tick left it and returns the raw input mask of the next tick, which the
//! Recorder journals.

mod greedy;
pub mod search;
mod splitter;

use jiro_core::game::Game;
use jiro_core::types::InputMask;

use crate::scenarios::play::{CaptureBot, random_play};
use greedy::{Caution, Greedy};
use search::Search;
use splitter::Splitter;

#[cfg(test)]
mod tests;

/// EdgeNibbler's longest leg, in cells.
const NIBBLE_LEG: u8 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Policy {
    /// Small U-shaped cuts from the rail.
    EdgeNibbler,
    /// The largest rectangle out of the boss's reach and away from the minions.
    Greedy,
    /// Greedy with a thin margin: it starts cuts the boss can reach while they are open.
    Bold,
    /// Bold's cuts until a lost life leaves it at its last one, then Greedy's, which keep the
    /// claim rather than risk a level that scores zero (D5). Until rules version 6 this was the
    /// committer, which banked the claim with X there.
    Hedger,
    /// Random directions, the baseline.
    RandomWalk,
    /// Searches the level's future with the core, within its compute budget (plan M4.13).
    Search,
    /// On a level with two bosses, a straight cut that separates them whenever one is out of
    /// their reach, and Bold's cuts otherwise (plan M5.18): the split-seeking test policy.
    Splitter,
}

impl Policy {
    /// The scripted policies: calibrate plays every one, and a reference mix draws from them.
    /// `Search` and `Splitter`, a test policy for twin-boss levels, are not, so the reference
    /// report and the calibration never play them.
    pub const ALL: [Self; 5] = [
        Self::EdgeNibbler,
        Self::Greedy,
        Self::Bold,
        Self::Hedger,
        Self::RandomWalk,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::EdgeNibbler => "edge-nibbler",
            Self::Greedy => "greedy",
            Self::Bold => "bold",
            Self::Hedger => "hedger",
            Self::RandomWalk => "random-walk",
            Self::Search => "search",
            Self::Splitter => "splitter",
        }
    }

    pub fn parse(name: &str) -> Result<Self, String> {
        let policies = Self::ALL.into_iter().chain([Self::Search, Self::Splitter]);
        policies
            .clone()
            .find(|policy| policy.name() == name)
            .ok_or_else(|| {
                let names: Vec<&str> = policies.map(|policy| policy.name()).collect();
                format!("unknown policy {name:?}: one of {}", names.join(", "))
            })
    }

    /// A bot of this policy, its randomness seeded with `seed`.
    pub fn bot(self, seed: u64) -> Box<dyn FnMut(&Game) -> InputMask> {
        match self {
            Self::EdgeNibbler => {
                let mut bot = CaptureBot::new(seed, NIBBLE_LEG);
                Box::new(move |game| bot.direction(game).mask())
            }
            Self::Greedy => {
                let mut bot = Greedy::new(seed, Caution::CAREFUL);
                Box::new(move |game| bot.mask(game))
            }
            Self::Bold => {
                let mut bot = Greedy::new(seed, Caution::BOLD);
                Box::new(move |game| bot.mask(game))
            }
            Self::Hedger => {
                let mut bot = Greedy::new(seed, Caution::BOLD);
                let mut start_lives = None;
                Box::new(move |game| {
                    let start = *start_lives.get_or_insert(game.player.lives);
                    if game.player.lives == 1 && start > 1 {
                        bot.set_caution(Caution::CAREFUL);
                    }
                    bot.mask(game)
                })
            }
            Self::RandomWalk => Box::new(random_play(seed, 8, false)),
            Self::Search => {
                let mut bot = Search::new(search::UNITS_PER_TICK);
                Box::new(move |game| bot.mask(game))
            }
            Self::Splitter => {
                let mut bot = Splitter::new(seed);
                Box::new(move |game| bot.mask(game))
            }
        }
    }
}
