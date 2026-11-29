use jiro_core::game::{EndReason, Game};
use jiro_core::level::{Level, decode};

use super::*;
use crate::scenarios::play::{header, play};

fn l01() -> Level {
    let bytes = std::fs::read(crate::repo_root().join("levels/01-open.bin")).expect("L01");
    decode(&bytes).expect("decode")
}

#[test]
fn greedy_clears_the_open_field_level() {
    let level = l01();
    for k in 0..10 {
        let recorder = play(
            &level,
            &header(&level, [k; 32]),
            Policy::Greedy.bot(u64::from(k)),
            |_| {},
        )
        .expect("play");
        assert_eq!(recorder.game().end, Some(EndReason::Cleared), "run {k}");
    }
}

/// The masks of a fresh `policy` bot on `game`, then on `game` at `lives`.
fn masks_at(policy: Policy, game: &Game, lives: u8) -> [InputMask; 2] {
    let mut bot = policy.bot(1);
    let first = bot(game);
    let mut later = game.clone();
    later.player.lives = lives;
    [first, bot(&later)]
}

#[test]
fn committer_cuts_like_greedy_once_a_lost_life_leaves_its_last() {
    let game = Game::new(&l01(), &[1; 32], 0).expect("game");
    let mut last_life = game.clone();
    last_life.player.lives = 1;
    let greedy = Policy::Greedy.bot(1)(&last_life);
    assert_eq!(masks_at(Policy::Committer, &game, 1)[1], greedy);
}

#[test]
fn committer_cuts_like_bold_at_two_lives() {
    let game = Game::new(&l01(), &[1; 32], 0).expect("game");
    assert_eq!(
        masks_at(Policy::Committer, &game, 2),
        masks_at(Policy::Bold, &game, 2)
    );
}

#[test]
fn every_policy_parses_from_its_name() {
    for policy in Policy::ALL {
        assert_eq!(Policy::parse(policy.name()), Ok(policy));
    }
}

#[test]
fn search_parses_from_its_name() {
    assert_eq!(Policy::parse("search"), Ok(Policy::Search));
}

/// Calibrate and the reference report play `Policy::ALL`, so `Search` must stay out of it.
#[test]
fn search_is_not_a_scripted_policy() {
    assert!(!Policy::ALL.contains(&Policy::Search));
}
