# Interview Evidence Schema

This project treats every resident answer as evidence, not as a loose persona note.
Each evidence row represents one respondent's answer to one discussion-guide question.

## Required Outputs

The import pipeline must generate:

- `data/processed/interview_evidence.json`
- `data/processed/residents.json`
- `data/processed/market_knowledge.json`
- `data/processed/raw_import_report.json`

## Strict Evidence Fields

Every evidence object must include the fields below. Unknown personal facts stay blank
or `unclear`; they must not be filled with market-level assumptions.

### Source Location

- `evidence_id`
- `import_batch_id`
- `source_file`
- `source_sheet`
- `source_row`
- `source_column`
- `respondent_id`
- `respondent_name_raw`
- `current_phone_raw`
- `interview_module`
- `question_id`
- `question_text_raw`
- `answer_text_raw`

### Cleaning And Segmentation

- `answer_text_clean`
- `answer_language`
- `segment_type`
- `segment_granularity`
- `claim_summary_cn`
- `claim_summary_en`
- `is_empty_or_invalid`
- `cleaning_notes`

### Respondent Profile

- `life_stage`
- `occupation_or_role`
- `city_or_area`
- `family_context`
- `income_budget_signal`
- `future_goal`
- `daily_routine`
- `social_context`

### Mobile Behavior

- `phone_usage_scenario`
- `usage_frequency_signal`
- `key_apps_or_platforms`
- `pain_points`
- `valued_features`
- `purchase_trigger`
- `purchase_barrier`
- `decision_influencers`
- `channel_signal`

### Brand And Product Attitudes

- `mentioned_brands`
- `mentioned_models`
- `brand_sentiment`
- `current_phone_satisfaction`
- `infinix_signal`
- `tecno_signal`
- `samsung_signal`
- `vivo_oppo_signal`
- `price_sensitivity`
- `feature_sensitivity`
- `status_signal`

### Agent Psychology Model

- `beliefs`
- `motivations`
- `tradeoff_logic`
- `risk_aversion`
- `aspiration_signal`
- `trust_sources`
- `likely_response_pattern`
- `do_not_infer_beyond`

### Evidence Quality

- `evidence_strength`
- `evidence_type`
- `supporting_quote`
- `supporting_quote_ids`
- `contradiction_ids`
- `confidence_score`
- `review_status`
- `review_notes`

### Retrieval And Citation

- `keywords_cn`
- `keywords_en`
- `tags`
- `embedding_text`
- `quote_display_text`
- `citation_label`
- `source_trace`

## Review Rule

Fields derived from the respondent's own words may be auto-extracted. Any broader
interpretation must be marked through `evidence_type`, `confidence_score`, and
`supporting_quote_ids`. The app should surface uncertainty instead of hiding it.
