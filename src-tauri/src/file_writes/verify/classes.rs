/*
 * The mismatch classes a verified write is sorted into. Edited, derived and slack are the changes a
 * write may make; any other class refuses the file before the swap.
 */

// -- Library Imports --
use std::fmt;

/// What a difference between the source and the temp is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Class {
    /// A unit the plan names, holding what the plan says.
    Edited,
    /// A size, length, flag or offset recomputed from the rest of the file.
    Derived,
    /// Padding that changed length.
    Slack,
    /// Source bytes, a unit or a scanned value the plan does not account for.
    Loss,
    /// Units the plan does not name, out of their source order.
    Reorder,
    /// Audio that is not the source's, or not the kept part of it.
    PayloadChange,
    /// A temp the format's walker, the tag reader or the decoder cannot read.
    Unparsed,
}

impl Class {
    /// Whether a write with a difference of this class may replace its source.
    pub fn passes(self) -> bool {
        matches!(self, Class::Edited | Class::Derived | Class::Slack)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Class::Edited => "edited",
            Class::Derived => "derived",
            Class::Slack => "slack",
            Class::Loss => "loss",
            Class::Reorder => "reorder",
            Class::PayloadChange => "payload change",
            Class::Unparsed => "unparsed",
        }
    }
}

impl fmt::Display for Class {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// How many differences of each passing class a verified write holds.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Classes {
    pub edited: u32,
    pub derived: u32,
    pub slack: u32,
}

impl Classes {
    /// The line logged once per verified file, `op` naming the write.
    pub fn log_line(&self, op: &str) -> String {
        format!(
            "[file_writes] verified {op}: edited {}, derived {}, slack {}",
            self.edited, self.derived, self.slack
        )
    }
}
