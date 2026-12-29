//! Rules and text handling ported from duc99nd/skillguard@0.1.6 (MIT License).
//! See UPSTREAM.md in this directory for what was taken, left out and changed.

pub mod document;
pub mod evasion;
pub mod execution;
pub mod exfiltration;
pub mod injection;
pub mod matches;
pub mod normalize;
pub mod permissions;
pub mod unicode;

use matches::Matches;

/// Run every ported rule except the download rule, which `downloads` replaces.
pub fn check(matches: &mut Matches) {
    evasion::check(matches);
    if !matches.document.is_data {
        unicode::check(matches);
    }
    permissions::check(matches);
    matches.push_patterns(injection::rules());
    matches.push_patterns(exfiltration::rules());
    matches.push_patterns(execution::rules());
}
