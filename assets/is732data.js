/* IS 732 load & cable-size calculator — THE data file.
   =========================================================================
   THIS FILE SHIPS EMPTY, ON PURPOSE.

   Every current-carrying capacity, derating factor, diversity factor,
   permitted voltage drop and breaker rating this tool uses comes from the
   tables in YOUR copy of IS 732 and the National Electrical Code. None of
   them are reproduced here, and none are hard-coded anywhere else in the
   tool. There is no example table either: a sibling tool in this catalogue
   found that operators copy the example numbers straight into production,
   so an example file is itself a route to a fabricated ampacity. The
   required SHAPE is published below and rendered in the UI instead.

   An undersized cable starts a fire and a wrong breaker leaves a circuit
   unprotected. An authoritative-looking wrong ampacity in a tool like this
   is far more dangerous than an empty table the electrician has to fill in
   from the standard in front of them.

   WHAT YOU LOAD vs WHAT THE TOOL DERIVES
     loaded (table lookups — the tool invents none of these)
       cables     .. current-carrying capacity and conductor resistance for
                     a size, in YOUR conductor material, insulation,
                     installation method and phase arrangement
       derating   .. grouping and ambient-temperature factors
       diversity  .. diversity / demand factors per load category
       limits     .. the permitted voltage drop, as a percentage
       breakers   .. the protective-device ratings you can actually buy
       earth      .. the k value and disconnection time for the adiabatic
                     earth-conductor equation
     derived (plain arithmetic, shown step by step in every result)
       load summation, applying a diversity factor, design current,
       the derating chain, voltage drop, Ib <= In <= Iz coordination,
       and S = sqrt(I^2 * t) / k for the protective conductor

   EVERY NUMBER IS A STRING in this file and in anything you paste into the
   tool. JSON numbers are binary floats and "7.41" is not representable as
   one; the parser rejects a raw JSON number so a rounding error can never
   reach a cable size. Every row must also name the `table` it was read from
   and the `edition` of the document — a row without both is rejected, so a
   figure can never appear in a result with nothing behind it.
   ========================================================================= */
(function (root) {
  "use strict";

  // The shape the tool requires. Field -> unit / meaning. No values: the UI
  // renders this as the template, and the blank export is generated from it.
  var SHAPE = {
    cables: {
      what: "One row per size you can actually install, read from the current-carrying-capacity table for YOUR conductor material, insulation, installation method and phase arrangement.",
      fields: [
        ["size", "conductor cross-section in square millimetres, as a decimal string"],
        ["material", "conductor material exactly as your table names it, e.g. copper / aluminium"],
        ["insulation", "insulation exactly as your table names it, e.g. PVC / XLPE"],
        ["method", "installation / reference method exactly as your table names it"],
        ["phase", "\"1ph\" or \"3ph\" — which column of the table this row is from"],
        ["amps", "tabulated current-carrying capacity in amperes, as a string"],
        ["mohmPerM", "conductor resistance in milliohm per metre, as a string"],
        ["xmohmPerM", "reactance in milliohm per metre, as a string — optional; omit it and the voltage drop is resistance-only and says so"],
        ["table", "the table it was read from, named as your copy names it"],
        ["edition", "the edition / year of the document you read"]
      ]
    },
    derating: {
      what: "Grouping and ambient-temperature correction factors from the derating tables.",
      fields: [
        ["kind", "\"grouping\" or \"ambient\""],
        ["label", "the condition the factor is for, e.g. the number of circuits or the ambient temperature"],
        ["factor", "the factor itself, as a decimal string"],
        ["table", "the table it was read from"],
        ["edition", "the edition / year of the document you read"]
      ]
    },
    diversity: {
      what: "Diversity / demand factors per load category. A category with no row here gets NO diversity applied and the result says so loudly.",
      fields: [
        ["category", "your own category name — it must match the category on the load rows"],
        ["factor", "the diversity factor, as a string"],
        ["table", "the table it was read from"],
        ["edition", "the edition / year of the document you read"]
      ]
    },
    limits: {
      what: "The permitted voltage drop. One object, not a list.",
      fields: [
        ["dropPercent", "permitted drop as a percentage of nominal voltage, as a string"],
        ["table", "the clause or table that states it"],
        ["edition", "the edition / year of the document you read"]
      ]
    },
    breakers: {
      what: "The protective-device ratings available to you. The tool coordinates against these and never proposes a rating that is not on this list.",
      fields: [
        ["rating", "rated current In in amperes, as a string"],
        ["type", "your own label for the device, e.g. the curve or family"],
        ["table", "the catalogue or standard the rating is from"],
        ["edition", "the edition / year of the document you read"]
      ]
    },
    earth: {
      what: "Inputs to the adiabatic equation for the protective (earth) conductor. The equation is the tool's; k and t are yours.",
      fields: [
        ["label", "what this k applies to, e.g. the conductor material and insulation"],
        ["k", "the k value from the standard, as a string"],
        ["seconds", "the disconnection time t in seconds, as a string"],
        ["table", "the table k was read from"],
        ["edition", "the edition / year of the document you read"]
      ]
    }
  };

  // Seeded with nothing. Not one value. See the header.
  var EMPTY = {
    cables: [],
    derating: [],
    diversity: [],
    limits: null,
    breakers: [],
    earth: []
  };

  var api = { SHAPE: SHAPE, EMPTY: EMPTY };
  root.IS732Data = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
