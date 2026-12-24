# Flowcharts

The agent loop is in [agent-design.md](../ai/agent-design.md#the-loop). The finance pipeline is repeated below for one place to look.

## Onboarding

```mermaid
flowchart TD
  A["Public company page or home"] --> B["Sign up<br/>email and password, or Google"]
  B --> C{"Email switched on?"}
  C -->|yes| D["Confirm the address"]
  C -->|no| E["Signed in at once"]
  D --> E
  E --> F["Welcome<br/>market and explanation level"]
  F --> G["Agree to account and research terms<br/>required"]
  G --> H{"Allow AI processing?"}
  H -->|yes| I["Ask a first question<br/>suggested from the page they came from"]
  H -->|no| J["Company pages, screener, theses<br/>AI stays off, can be turned on later"]
  I --> K["Offer to save a thesis"]
  J --> K
  K --> L["Home"]
```

Email updates are a separate choice, off to begin with.

## Compliance gate

What decides whether something may be shown or sold. `policy.ts` holds the switch.

```mermaid
flowchart TD
  A["Request"] --> B{"What is it?"}
  B -->|"question to the copilot"| C{"Attack or out of scope?"}
  C -->|yes| D["Decline, offer an alternative"]
  C -->|no| E{"Asks for advice?"}
  E -->|yes| F["Evidence on both sides, no verdict"]
  E -->|no| G["Answer"]
  F --> H{"Checker: any advice words?"}
  G --> H
  H -->|yes| I["Repair, then remove"]
  H -->|no| J["Show with AI disclosure"]
  I --> J
  B -->|"buy a plan"| K{"Registered, or not production?"}
  K -->|no| L["REGULATORY_GATE"]
  K -->|yes| M["Checkout"]
  B -->|"deep memo top-up"| N{"Registered?"}
  N -->|no| L
  N -->|yes| M
  B -->|"publish a model portfolio"| O{"Registered?"}
  O -->|no| L
  O -->|yes| P["Allowed, no performance claims<br/>without a real record"]
  B -->|"show market data"| Q{"Licence allowed here?"}
  Q -->|no| R["Not available, with the reason"]
  Q -->|yes| S["Show with source and date"]
```

## Provider routing

```mermaid
flowchart TD
  A["Need: capability + company"] --> B["Next provider in the registry"]
  B --> C{"Offers this capability<br/>and covers this company?"}
  C -->|no| B
  C -->|yes| D{"Licence allowed<br/>in this environment?"}
  D -->|no| E["Keep the reason"] --> B
  D -->|yes| F{"Configured?<br/>keys and licence reference"}
  F -->|no| E
  F -->|yes| G["Use it. Store source, date, licence"]
  B -->|none left| H["Return the first reason<br/>shown next to Not available"]
```

## Screener

```mermaid
flowchart TD
  A["User types a sentence"] --> B["Rules read what they can"]
  B --> C{"Anything left?"}
  C -->|yes, AI is on| D["Model maps the rest<br/>to known metrics only"]
  C -->|no| E["Filters"]
  D --> F{"Valid against the schema?"}
  F -->|no| G["List as not understood"]
  F -->|yes| E
  C -->|yes, AI is off| G
  G --> E
  E --> H["User sees and edits the filters"]
  H --> I["Run: parameterised SQL<br/>over latest metrics"]
  I --> J["Results, plus how many companies<br/>had no data"]
  J --> K["Save, compare, or open a company"]
```

The model never writes SQL, and never invents a limit for words like "good" or "cheap".

## Agent loop, in short

```mermaid
flowchart LR
  A["Gate"] --> B["Tools gather evidence"] --> C["Draft"] --> D{"Checker"}
  D -->|pass| E["Show"]
  D -->|fail once| F["Repair"] --> D
  D -->|fail twice| G["Trim and list gaps"] --> E
```

## Finance pipeline

```mermaid
flowchart TD
  A["New statement"] --> B{"Same filing already stored?"}
  B -->|same numbers| C["Nothing to do"]
  B -->|our reading changed| D["Correct the row"]
  B -->|new filing| E["New version<br/>older row marked superseded"]
  D --> F["Integrity checks"]
  E --> F
  F --> G["Choose one basis<br/>consolidated first"]
  G --> H["Compute 42 metrics<br/>per period"]
  H --> I["Attach strictest licence,<br/>source and inputs"]
  I --> J["Replace the company's metrics<br/>in one transaction"]
  J --> K["Red flags, screener,<br/>thesis checks, copilot"]
```
