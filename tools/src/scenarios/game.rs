//! Game vectors (README §6.6): a level and a journal, with the Outcome or error that replay
//! returns and the trace of state hashes. Each scenario plays its journal through the Recorder
//! and checks that the run does what the vector is named for, so a scenario that stops
//! exercising its rule stops the build of `vectors/`.

use jiro_core::Error;
use jiro_core::game::{EndReason, Game};
use jiro_core::journal::{Event, Header};
use jiro_core::level::{Level, Rect, encode};
use jiro_core::minion::State;
use jiro_core::types::{Cell, InputMask, Pos};

use super::play::{Run, at, header, record, script};
use super::{game_cuts, game_hits, game_long, game_twins, journal, level};

pub struct GameCase {
    pub name: String,
    /// The README sections and rule tags the vector exercises.
    pub covers: Vec<String>,
    pub level: Vec<u8>,
    pub header: Header,
    pub journal: Vec<u8>,
    pub weight_bp: u16,
    pub expect: Result<EndReason, Error>,
    /// A README worked example for the state hash of tick 0, if any.
    pub tick_0_hash: Option<&'static str>,
}

pub fn game_case(
    name: &str,
    covers: &[&str],
    level: &Level,
    header: Header,
    journal: Vec<u8>,
    expect: Result<EndReason, Error>,
) -> GameCase {
    GameCase {
        name: name.to_string(),
        covers: covers.iter().map(|cover| cover.to_string()).collect(),
        level: encode(level).to_vec(),
        header,
        journal,
        weight_bp: 10_000,
        expect,
        tick_0_hash: None,
    }
}

/// The case of a recorded run, which must end as `expect`.
pub fn recorded(
    name: &str,
    covers: &[&str],
    level: &Level,
    header: Header,
    run: Run,
    expect: EndReason,
) -> Result<GameCase, String> {
    check(
        name,
        run.last().end == Some(expect),
        &format!("ends {expect:?}"),
    )?;
    Ok(game_case(
        name,
        covers,
        level,
        header,
        run.journal,
        Ok(expect),
    ))
}

/// Fails generation with what the scenario no longer does.
pub fn check(name: &str, holds: bool, what: &str) -> Result<(), String> {
    if holds {
        Ok(())
    } else {
        Err(format!("game {name}: the run no longer {what}"))
    }
}

/// The open-field level with its boss held still: the body starts at `spawn` and moves on ticks
/// 0, 255, 510 and so on.
pub fn calm(spawn: (u8, u8)) -> Level {
    let (x, y) = spawn;
    Level {
        spawn: Rect {
            x0: x,
            y0: y,
            x1: x,
            y1: y,
        },
        boss_period: 255,
        ..level::open_field()
    }
}

pub fn minion_pos(game: &Game, slot: usize) -> Option<Pos> {
    match game.minions.slots[slot]?.state {
        State::Live { pos, .. } => Some(pos),
        State::Destroyed { .. } => None,
    }
}

pub fn cases() -> Result<Vec<GameCase>, String> {
    let open_field_header = journal::header();
    let open_field_empty = GameCase {
        tick_0_hash: Some("0xb5535231486623b9396b6d436769db5fc7ba3518b3b37de5e3a9ddf08343d4ab"),
        ..game_case(
            "open-field-empty",
            &["§6.4", "R4.4-1", "R4.10-4", "PIN-08"],
            &level::open_field(),
            open_field_header,
            journal::encoded(&open_field_header, &[]),
            Ok(EndReason::TimeLimit),
        )
    };
    let mut cases = vec![open_field_empty];
    cases.extend(ends()?);
    cases.extend(rejections());
    cases.extend(game_cuts::cases()?);
    cases.extend(game_hits::cases()?);
    cases.extend(game_long::cases()?);
    cases.extend(game_twins::cases()?);
    Ok(cases)
}

/// The ignored bit 6, X until rules version 6, and the time limit (README §4.10, §6.1).
fn ends() -> Result<Vec<GameCase>, String> {
    let calm = calm((25, 10));
    let short = Level {
        time_limit: 20,
        ..calm
    };
    let short_header = header(&short, journal::header().run_nonce);
    let at_last_tick = record(&short, &short_header, |game| {
        if game.ticks_used == 19 {
            InputMask::RIGHT
        } else {
            game.mask
        }
    })?;
    check(
        "event-at-last-tick",
        at_last_tick.events() == 1 && at_last_tick.last().ticks_used == 20,
        "applies an event at tick T − 1",
    )?;

    let ignored_x = record(
        &short,
        &short_header,
        script(&[(InputMask::UP, 5)], InputMask::IGNORED_X),
    )?;
    let last = ignored_x.last();
    check(
        "ignored-x-during-cut",
        ignored_x.events() == 2
            && last.ticks_used == 20
            && last.player.cutting
            && last.grid.count(Cell::Trail) == 9
            && last.player.pos == at(30, 50),
        "holds X mid-cut, which stops the player without ending the level or erasing the trail",
    )?;

    Ok(vec![
        recorded(
            "ignored-x-during-cut",
            &[
                "§4.10", "§6.1", "R4.4-6", "R4.5-8", "R4.10-1", "R4.10-4", "COV-11",
            ],
            &short,
            short_header,
            ignored_x,
            EndReason::TimeLimit,
        )?,
        recorded(
            "event-at-last-tick",
            &["§4.4", "R4.4-1", "R4.4-12", "R4.10-4", "COV-12"],
            &short,
            short_header,
            at_last_tick,
            EndReason::TimeLimit,
        )?,
    ])
}

/// Journals that replay rejects (README §6.3): codes 12, 13 and 14, and a level that fails its
/// checks before its id is compared.
fn rejections() -> Vec<GameCase> {
    let open_field = level::open_field();
    let open_field_header = journal::header();
    let short = Level {
        time_limit: 20,
        ..calm((25, 10))
    };
    let short_header = header(&short, journal::header().run_nonce);
    let one_life = game_hits::with_border_minion(Level {
        lives: 1,
        ..calm((25, 10))
    });
    let one_life_header = header(&one_life, journal::header().run_nonce);
    let no_lives = Level {
        lives: 0,
        ..open_field
    };
    let no_lives_header = header(&no_lives, journal::header().run_nonce);
    let event = |tick, mask| Event { tick, mask };
    vec![
        game_case(
            "rejected-level-id",
            &["§6.3", "§7.3"],
            &calm((25, 10)),
            open_field_header,
            journal::encoded(&open_field_header, &[]),
            Err(Error::LevelId),
        ),
        game_case(
            "rejected-event-at-time-limit",
            &["§6.3", "R4.4-1", "COV-12"],
            &short,
            short_header,
            journal::encoded(&short_header, &[event(20, InputMask::RIGHT)]),
            Err(Error::EventPastTimeLimit),
        ),
        game_case(
            "rejected-event-after-end",
            &["§6.3", "R4.4-4"],
            &one_life,
            one_life_header,
            // The minion takes the last life within 20 ticks.
            journal::encoded(&one_life_header, &[event(100, InputMask::UP)]),
            Err(Error::EventAfterEnd),
        ),
        game_case(
            "rejected-level-before-its-id",
            &["§5", "§6.3"],
            &no_lives,
            no_lives_header,
            // The open field's id, not this level's: the level's own check (33) comes first.
            journal::encoded(&journal::header(), &[]),
            Err(Error::Lives),
        ),
    ]
}
