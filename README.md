# IS 732 load & cable-size calculator

A free, offline, single-page calculator for electricians and solar installers: add up the
connected load, apply the diversity and derating factors **from your own copy of the code**,
and get a cable size, breaker rating, voltage drop and earth-conductor size you can justify
line by line — with a **printable A4 load schedule** to attach to the quote.

Part of the **Open MSME** family of free tools for micro and small businesses in India and
the Philippines.

> **This is a load-estimation and sizing aid for preparing a quote.** It does **not** replace
> design and verification by a competent, licensed person under **IS 732** (Code of Practice
> for Electrical Wiring Installations) and the **National Electrical Code**. The installer
> remains responsible for the installation. Nothing here certifies anything or makes anyone
> compliant.

## It ships no code table. Not one value.

An undersized cable starts a fire; a wrong breaker leaves a circuit unprotected. An
authoritative-looking wrong ampacity in a tool like this is far more dangerous than an
empty table the electrician has to fill in from the standard in front of them.

So this tool contains **no current-carrying capacities, no derating factors, no diversity
factors, no permitted voltage drop and no breaker ratings** — not in the code, not in a
data file, and **not even as an example**. A sibling tool in this catalogue found that
operators copy example numbers straight into production work, which makes an example file
itself a route to a fabricated ampacity. Instead the tool publishes the **shape** the table
must have, renders it in the UI, and exports a blank template with field names and units
and no values at all.

What follows from that:

- **With no table loaded, no cable size is produced.** There is no default, no fallback and
  no "typical" value. The result panel says so in red.
- Every row you load must name the **table** it was read from and the **edition** of the
  document. A row that does not is rejected at load time.
- Every number in a result shows which table and edition it came from.
- Every result is stamped **DRAFT** until you tick that you have checked each figure against
  your own copy — and it stays DRAFT while any note remains unresolved.
- A load category with **no** diversity factor in your table gets **none applied**: the full
  connected load is carried through and the result says so. The tool never quietly assumes 1.0.

## Derived here · looked up from your table

| Derived by this tool (and shown step by step) | Looked up from your table (never invented) |
|---|---|
| Summing the connected load; applying a diversity factor; design current `I = P ÷ (V · cosφ)` single phase and `I = P ÷ (√3 · V_LL · cosφ)` three phase; line-to-neutral voltage `V_LL ÷ √3`; the derating chain; voltage drop `2 · I · L · (R·cosφ + X·sinφ)` single phase and the `√3` form three phase; the coordination test `Ib ≤ In ≤ Iz`; and `S = √(I²·t) ÷ k` for the protective conductor. | Current-carrying capacity for a size — which depends on conductor material, insulation, installation method, grouping and ambient temperature; conductor resistance and reactance per metre; grouping and ambient derating factors; diversity factors; the permitted voltage drop; the breaker ratings you can buy; and `k` and `t` for the adiabatic equation. |

## What it does

1. **Load schedule.** Each load gets a description, watts, quantity and your own category.
   The category is what the diversity factor is looked up by.
2. **Design current, per phase.** A single-phase load draws its current in one phase; a
   three-phase load draws line current in all three. **The worst-loaded phase sizes the
   cable** — not the average.
3. **Breaker.** The smallest rating in *your* list at or above the design current. If nothing
   in your list reaches it, no size is offered at all: the circuit cannot be protected.
4. **Cable size.** Sizes from your table, smallest first. Each one's tabulated capacity goes
   through the derating chain you selected (grouping, then ambient) to give `Iz`, and the
   voltage drop over your run is computed from that row's resistance. The first size that
   carries the design current, is at or above the breaker rating, and stays within your
   permitted drop is the answer — and **every size rejected on the way is listed with the
   reason**.
5. **Protective conductor.** The adiabatic relationship `S = √(I²·t) ÷ k`, with `k` and `t`
   from your table and the fault current from you. The result is matched to the smallest
   size in *your* table at or above it — the tool has no size series of its own.
6. **Printable A4 load schedule** carrying the loads, the diversity applied, the table row
   and edition, the derating chain, the coordination test, the drop, the working step by
   step, and the scope statement.

## Who it's for

Residential and commercial electricians and solar installers who size circuits by thumb rule
today, and want a number they can show a customer the working for.

## The named rules it implements

| Named in the tool | What the tool does with it |
|---|---|
| **IS 732** — Code of Practice for Electrical Wiring Installations | Named as the source the operator reads their ampacity, derating, diversity and voltage-drop values **out of**. The tool reproduces none of them and quotes no clause or table number of its own. |
| **National Electrical Code** | Named alongside IS 732 as the document the installation must be designed and verified against. The tool quotes nothing from it. |
| `Ib ≤ In ≤ Iz` coordination | Implemented as arithmetic: design current ≤ protective-device rating ≤ derated cable capacity, with all three numbers shown. |
| Adiabatic equation `S = √(I²·t) ÷ k` | Implemented as arithmetic; `k` and `t` are operator-supplied table values. |

No clause number, table number, form number, rate or limit is asserted by this tool. Where a
figure is a code value, it is a field in your table file with a `table` and `edition` you fill in.

## The table file

Download the blank template from the UI, fill it from your copy of the standard, and paste it
back. It stays in your browser (`localStorage`) and is never uploaded.

```
cables     size, material, insulation, method, phase, amps, mohmPerM, [xmohmPerM], table, edition
derating   kind ("grouping"|"ambient"), label, factor, table, edition
diversity  category, factor, table, edition
limits     dropPercent, table, edition
breakers   rating, type, table, edition
earth      label, k, seconds, table, edition
```

**Every number must be a JSON string**, e.g. `"7.41"`, not `7.41`. A raw JSON number is
**rejected**, because JSON numbers are binary floats and `7.41` is not representable as one.
A rounding error must never reach a cable size.

## Install and run

A static page — no build step, no dependencies, no network calls.

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/is-732-load-cable-size-calculator.git
cd is-732-load-cable-size-calculator
python3 -m http.server 20331
```

Then open <http://localhost:20331/>. You can also open `index.html` directly, or use the
hosted copy — it is the same page.

Run the tests (Node 18+, no dependencies):

```sh
node --test
```

The test fixtures use deliberately round, implausible numbers (11 A on 1.5 mm², exactly
10.000 mΩ/m) whose `table` and `edition` are both `FIXTURE`, so they cannot be mistaken for
values read out of a standard. **Do not copy them into a real table.**

## Rounding and units

Every stored number is an exact scaled integer — milliwatts, milliamperes, millivolts,
millimetres, microohms per metre, hundredths of mm², ten-thousandths for a factor, hundredths
of a percent. **No binary floating point is used anywhere.** Divisions round half away from
zero. `√3` and `sin φ` are integer square roots taken at 1e9 and 1e4 and floored. A derating
chain reports each step from the exact product of the factors so far, so the displayed steps
are ordered while the final capacity does not depend on the order. **Cable size is never
rounded**: it is chosen from the sizes in your own table.

## Scope and accuracy — what it does NOT do

- It does **not** contain IS 732, the National Electrical Code, or any table from either, and
  it will not tell you what a factor or an ampacity is.
- It does **not** check short-circuit withstand, discrimination between devices, earth-fault
  loop impedance, arc flash, harmonics, or the thermal effect of a motor starting current.
- It sums real power and converts at **one circuit power factor**; loads with genuinely
  different power factors are not vector-summed.
- It assumes **you** have assigned single-phase loads to phases. It will not balance them.
- It does **not** verify that the installation method you picked matches the one your table
  row was tabulated for. That is your reading of your own table.
- It is not a register and keeps no record: close the tab and the loads are gone. Your table
  is kept in this browser's local storage, readable by anyone with access to this browser
  profile on this machine, and by nothing else.
- It makes **no network calls**. Nothing is uploaded.

Have the installation designed and verified by a competent, licensed person under IS 732 and
the National Electrical Code before anything is installed or energised.

MIT licensed.
