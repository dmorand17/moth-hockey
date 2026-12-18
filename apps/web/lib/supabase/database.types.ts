export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      account_requests: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
          reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["account_request_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          full_name: string
          id?: string
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["account_request_status"]
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["account_request_status"]
        }
        Relationships: []
      }
      ai_price_table: {
        Row: {
          created_at: string
          effective_from: string
          id: string
          model: string
          note: string | null
          unit: string
          usd_per_unit: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          effective_from?: string
          id?: string
          model: string
          note?: string | null
          unit: string
          usd_per_unit: number
        }
        Update: {
          created_at?: string
          effective_from?: string
          id?: string
          model?: string
          note?: string | null
          unit?: string
          usd_per_unit?: number
        }
        Relationships: []
      }
      ai_usage_events: {
        Row: {
          created_at: string
          est_cost_usd: number | null
          game_id: string | null
          id: string
          meta: Json
          metric: string
          model: string
          provider: string | null
          quantity: number
          session_id: string
          source: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          est_cost_usd?: number | null
          game_id?: string | null
          id?: string
          meta?: Json
          metric: string
          model: string
          provider?: string | null
          quantity: number
          session_id: string
          source: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          est_cost_usd?: number | null
          game_id?: string | null
          id?: string
          meta?: Json
          metric?: string
          model?: string
          provider?: string | null
          quantity?: number
          session_id?: string
          source?: string
          user_id?: string | null
        }
        Relationships: []
      }
      content_pages: {
        Row: {
          body_md: string
          id: string
          section: Database["public"]["Enums"]["content_section"]
          slug: string
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body_md?: string
          id?: string
          section: Database["public"]["Enums"]["content_section"]
          slug: string
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          body_md?: string
          id?: string
          section?: Database["public"]["Enums"]["content_section"]
          slug?: string
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      game_appearances: {
        Row: {
          game_id: string
          is_sub: boolean
          player_id: string
          position: Database["public"]["Enums"]["player_position"] | null
          team_id: string
        }
        ComputedFields: never
        Insert: {
          game_id: string
          is_sub?: boolean
          player_id: string
          position?: Database["public"]["Enums"]["player_position"] | null
          team_id: string
        }
        Update: {
          game_id?: string
          is_sub?: boolean
          player_id?: string
          position?: Database["public"]["Enums"]["player_position"] | null
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_appearances_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_appearances_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_appearances_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      game_availability: {
        Row: {
          game_id: string
          player_id: string
          status: Database["public"]["Enums"]["availability_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          game_id: string
          player_id: string
          status: Database["public"]["Enums"]["availability_status"]
          updated_at?: string
        }
        Update: {
          game_id?: string
          player_id?: string
          status?: Database["public"]["Enums"]["availability_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_availability_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_availability_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
        ]
      }
      game_events: {
        Row: {
          assist1_player_id: string | null
          assist2_player_id: string | null
          clock_seconds: number
          created_at: string
          game_id: string
          id: string
          notes: string | null
          penalty_shot_result:
            Database["public"]["Enums"]["penalty_shot_result"] | null
          penalty_shot_taker_id: string | null
          penalty_type: string | null
          penalty_type_other: string | null
          period: number
          player_id: string | null
          team_id: string
          type: Database["public"]["Enums"]["game_event_type"]
        }
        ComputedFields: never
        Insert: {
          assist1_player_id?: string | null
          assist2_player_id?: string | null
          clock_seconds: number
          created_at?: string
          game_id: string
          id?: string
          notes?: string | null
          penalty_shot_result?:
            Database["public"]["Enums"]["penalty_shot_result"] | null
          penalty_shot_taker_id?: string | null
          penalty_type?: string | null
          penalty_type_other?: string | null
          period: number
          player_id?: string | null
          team_id: string
          type: Database["public"]["Enums"]["game_event_type"]
        }
        Update: {
          assist1_player_id?: string | null
          assist2_player_id?: string | null
          clock_seconds?: number
          created_at?: string
          game_id?: string
          id?: string
          notes?: string | null
          penalty_shot_result?:
            Database["public"]["Enums"]["penalty_shot_result"] | null
          penalty_shot_taker_id?: string | null
          penalty_type?: string | null
          penalty_type_other?: string | null
          period?: number
          player_id?: string | null
          team_id?: string
          type?: Database["public"]["Enums"]["game_event_type"]
        }
        Relationships: [
          {
            foreignKeyName: "game_events_assist1_player_id_fkey"
            columns: ["assist1_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_events_assist2_player_id_fkey"
            columns: ["assist2_player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_events_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_events_penalty_shot_taker_id_fkey"
            columns: ["penalty_shot_taker_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_events_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_events_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      game_subs: {
        Row: {
          added_by: string | null
          created_at: string
          game_id: string
          player_id: string
          position: Database["public"]["Enums"]["player_position"]
          team_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          game_id: string
          player_id: string
          position?: Database["public"]["Enums"]["player_position"]
          team_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          game_id?: string
          player_id?: string
          position?: Database["public"]["Enums"]["player_position"]
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_subs_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_subs_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_subs_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      game_voice_log: {
        Row: {
          args: Json | null
          created_at: string
          created_by: string | null
          game_id: string
          id: number
          kind: string
          result: Json | null
          text: string
          tool: string | null
        }
        ComputedFields: never
        Insert: {
          args?: Json | null
          created_at?: string
          created_by?: string | null
          game_id: string
          id?: never
          kind: string
          result?: Json | null
          text?: string
          tool?: string | null
        }
        Update: {
          args?: Json | null
          created_at?: string
          created_by?: string | null
          game_id?: string
          id?: never
          kind?: string
          result?: Json | null
          text?: string
          tool?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "game_voice_log_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_write_ups: {
        Row: {
          body: string
          edited_at: string | null
          edited_by: string | null
          game_id: string
          generated_at: string
          headline: string
          hidden: boolean
          input: Json | null
          kind: Database["public"]["Enums"]["write_up_kind"]
          model: string
        }
        ComputedFields: never
        Insert: {
          body: string
          edited_at?: string | null
          edited_by?: string | null
          game_id: string
          generated_at?: string
          headline: string
          hidden?: boolean
          input?: Json | null
          kind: Database["public"]["Enums"]["write_up_kind"]
          model: string
        }
        Update: {
          body?: string
          edited_at?: string | null
          edited_by?: string | null
          game_id?: string
          generated_at?: string
          headline?: string
          hidden?: boolean
          input?: Json | null
          kind?: Database["public"]["Enums"]["write_up_kind"]
          model?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_write_ups_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      games: {
        Row: {
          away_score: number
          away_team_id: string | null
          clock_seconds: number
          created_at: string
          decided_in: Database["public"]["Enums"]["game_decided_in"] | null
          home_score: number
          home_team_id: string | null
          id: string
          kind: Database["public"]["Enums"]["game_kind"]
          location: string | null
          period: number
          playoff_round: Database["public"]["Enums"]["playoff_round"] | null
          scheduled_at: string
          season_id: string
          shootout_away_goals: number | null
          shootout_home_goals: number | null
          status: Database["public"]["Enums"]["game_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          away_score?: number
          away_team_id?: string | null
          clock_seconds?: number
          created_at?: string
          decided_in?: Database["public"]["Enums"]["game_decided_in"] | null
          home_score?: number
          home_team_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["game_kind"]
          location?: string | null
          period?: number
          playoff_round?: Database["public"]["Enums"]["playoff_round"] | null
          scheduled_at: string
          season_id: string
          shootout_away_goals?: number | null
          shootout_home_goals?: number | null
          status?: Database["public"]["Enums"]["game_status"]
          updated_at?: string
        }
        Update: {
          away_score?: number
          away_team_id?: string | null
          clock_seconds?: number
          created_at?: string
          decided_in?: Database["public"]["Enums"]["game_decided_in"] | null
          home_score?: number
          home_team_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["game_kind"]
          location?: string | null
          period?: number
          playoff_round?: Database["public"]["Enums"]["playoff_round"] | null
          scheduled_at?: string
          season_id?: string
          shootout_away_goals?: number | null
          shootout_home_goals?: number | null
          status?: Database["public"]["Enums"]["game_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "games_away_team_id_fkey"
            columns: ["away_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_home_team_id_fkey"
            columns: ["home_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "games_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      milkman_settings: {
        Row: {
          id: number
          llm_model: string | null
          stt_language: string | null
          stt_model: string | null
          tts_model: string | null
          tts_voice: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: number
          llm_model?: string | null
          stt_language?: string | null
          stt_model?: string | null
          tts_model?: string | null
          tts_voice?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: number
          llm_model?: string | null
          stt_language?: string | null
          stt_model?: string | null
          tts_model?: string | null
          tts_voice?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      player_awards: {
        Row: {
          award_type: string
          created_at: string
          id: string
          notes: string | null
          player_id: string
          season_id: string | null
        }
        ComputedFields: never
        Insert: {
          award_type: string
          created_at?: string
          id?: string
          notes?: string | null
          player_id: string
          season_id?: string | null
        }
        Update: {
          award_type?: string
          created_at?: string
          id?: string
          notes?: string | null
          player_id?: string
          season_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "player_awards_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_awards_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      players: {
        Row: {
          created_at: string
          first_name: string
          id: string
          last_name: string
          photo_url: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          first_name: string
          id?: string
          last_name: string
          photo_url?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          first_name?: string
          id?: string
          last_name?: string
          photo_url?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      posts: {
        Row: {
          author_id: string
          body: string
          created_at: string
          edited_at: string | null
          game_id: string | null
          id: string
          parent_id: string | null
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body: string
          created_at?: string
          edited_at?: string | null
          game_id?: string | null
          id?: string
          parent_id?: string | null
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          edited_at?: string | null
          game_id?: string | null
          id?: string
          parent_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "posts_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      schedule_skips: {
        Row: {
          created_at: string
          id: string
          reason: string
          season_id: string
          skip_date: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reason: string
          season_id: string
          skip_date: string
        }
        Update: {
          created_at?: string
          id?: string
          reason?: string
          season_id?: string
          skip_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "schedule_skips_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      season_media: {
        Row: {
          blob_url: string
          caption: string
          content_type: string
          created_at: string
          height: number | null
          id: string
          pathname: string
          season_id: string
          size_bytes: number
          sort_order: number
          uploaded_by: string | null
          width: number | null
        }
        ComputedFields: never
        Insert: {
          blob_url: string
          caption?: string
          content_type: string
          created_at?: string
          height?: number | null
          id?: string
          pathname: string
          season_id: string
          size_bytes: number
          sort_order?: number
          uploaded_by?: string | null
          width?: number | null
        }
        Update: {
          blob_url?: string
          caption?: string
          content_type?: string
          created_at?: string
          height?: number | null
          id?: string
          pathname?: string
          season_id?: string
          size_bytes?: number
          sort_order?: number
          uploaded_by?: string | null
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "season_media_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      season_player_stats: {
        Row: {
          assists: number
          games_played: number
          goals: number
          goals_against: number | null
          losses: number | null
          ot_losses: number | null
          penalties: number
          penalty_shots_faced: number | null
          penalty_shots_made: number
          penalty_shots_saved: number | null
          penalty_shots_taken: number
          player_id: string
          position: Database["public"]["Enums"]["player_position"]
          season_id: string
          team_id: string | null
          wins: number | null
        }
        ComputedFields: never
        Insert: {
          assists?: number
          games_played?: number
          goals?: number
          goals_against?: number | null
          losses?: number | null
          ot_losses?: number | null
          penalties?: number
          penalty_shots_faced?: number | null
          penalty_shots_made?: number
          penalty_shots_saved?: number | null
          penalty_shots_taken?: number
          player_id: string
          position?: Database["public"]["Enums"]["player_position"]
          season_id: string
          team_id?: string | null
          wins?: number | null
        }
        Update: {
          assists?: number
          games_played?: number
          goals?: number
          goals_against?: number | null
          losses?: number | null
          ot_losses?: number | null
          penalties?: number
          penalty_shots_faced?: number | null
          penalty_shots_made?: number
          penalty_shots_saved?: number | null
          penalty_shots_taken?: number
          player_id?: string
          position?: Database["public"]["Enums"]["player_position"]
          season_id?: string
          team_id?: string | null
          wins?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "season_player_stats_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_player_stats_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_player_stats_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      season_recap_drafts: {
        Row: {
          draft_markdown: string
          edited_at: string | null
          edited_by: string | null
          generated_at: string
          input: NonNullable<Json>
          model: string
          season_id: string
        }
        ComputedFields: never
        Insert: {
          draft_markdown: string
          edited_at?: string | null
          edited_by?: string | null
          generated_at: string
          input: NonNullable<Json>
          model: string
          season_id: string
        }
        Update: {
          draft_markdown?: string
          edited_at?: string | null
          edited_by?: string | null
          generated_at?: string
          input?: NonNullable<Json>
          model?: string
          season_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "season_recap_drafts_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: true
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      season_recaps: {
        Row: {
          edited_at: string | null
          edited_by: string | null
          generated_at: string
          input: NonNullable<Json>
          model: string
          published: boolean
          published_at: string | null
          season_id: string
          summary_markdown: string
        }
        ComputedFields: never
        Insert: {
          edited_at?: string | null
          edited_by?: string | null
          generated_at: string
          input: NonNullable<Json>
          model: string
          published?: boolean
          published_at?: string | null
          season_id: string
          summary_markdown: string
        }
        Update: {
          edited_at?: string | null
          edited_by?: string | null
          generated_at?: string
          input?: NonNullable<Json>
          model?: string
          published?: boolean
          published_at?: string | null
          season_id?: string
          summary_markdown?: string
        }
        Relationships: [
          {
            foreignKeyName: "season_recaps_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: true
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      seasons: {
        Row: {
          created_at: string
          default_location: string | null
          end_date: string | null
          finalized_at: string | null
          id: string
          is_current: boolean
          name: string
          period_length_minutes: number
          point_system: string
          regular_weeks: number | null
          season_type: Database["public"]["Enums"]["season_type"]
          start_date: string
          tiebreakers: string[]
          year: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_location?: string | null
          end_date?: string | null
          finalized_at?: string | null
          id?: string
          is_current?: boolean
          name: string
          period_length_minutes?: number
          point_system?: string
          regular_weeks?: number | null
          season_type: Database["public"]["Enums"]["season_type"]
          start_date: string
          tiebreakers?: string[]
          year: number
        }
        Update: {
          created_at?: string
          default_location?: string | null
          end_date?: string | null
          finalized_at?: string | null
          id?: string
          is_current?: boolean
          name?: string
          period_length_minutes?: number
          point_system?: string
          regular_weeks?: number | null
          season_type?: Database["public"]["Enums"]["season_type"]
          start_date?: string
          tiebreakers?: string[]
          year?: number
        }
        Relationships: []
      }
      team_captains: {
        Row: {
          created_at: string
          season_id: string
          team_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          season_id: string
          team_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          season_id?: string
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_captains_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_captains_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_players: {
        Row: {
          is_captain: boolean
          jersey_number: number | null
          player_id: string
          position: Database["public"]["Enums"]["player_position"]
          season_id: string
          team_id: string
        }
        ComputedFields: never
        Insert: {
          is_captain?: boolean
          jersey_number?: number | null
          player_id: string
          position?: Database["public"]["Enums"]["player_position"]
          season_id: string
          team_id: string
        }
        Update: {
          is_captain?: boolean
          jersey_number?: number | null
          player_id?: string
          position?: Database["public"]["Enums"]["player_position"]
          season_id?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_players_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_players_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_players_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          color: string
          created_at: string
          id: string
          logo_url: string | null
          name: string
          season_id: string
          slug: string
        }
        ComputedFields: never
        Insert: {
          color: string
          created_at?: string
          id?: string
          logo_url?: string | null
          name: string
          season_id: string
          slug: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          logo_url?: string | null
          name?: string
          season_id?: string
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      user_profiles: {
        Row: {
          created_at: string
          email: string
          full_name: string | null
          phone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          full_name?: string | null
          phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string | null
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role: Database["public"]["Enums"]["user_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          role?: Database["public"]["Enums"]["user_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_new_game_sub: {
        Args: {
          p_first_name: string
          p_game_id: string
          p_last_name: string
          p_position: Database["public"]["Enums"]["player_position"]
          p_team_id: string
        }
        Returns: string
      }
      admin_user_last_sign_in: {
        Args: Record<PropertyKey, never>
        Returns: {
          last_sign_in_at: string
          user_id: string
        }[]
      }
      current_user_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"]
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_linked_player: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_scorekeeper_or_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      is_team_captain_or_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      reconcile_team_captain: {
        Args: { p_season: string; p_team: string }
        Returns: undefined
      }
    }
    Enums: {
      account_request_status: "pending" | "approved" | "denied"
      availability_status: "in" | "out"
      content_section: "rules" | "faq" | "league"
      game_decided_in: "regulation" | "ot" | "shootout"
      game_event_type: "goal" | "penalty"
      game_kind: "regular" | "playoff"
      game_status: "scheduled" | "live" | "final"
      penalty_shot_result: "goal" | "saved"
      player_position: "forward" | "defense" | "goalie"
      playoff_round: "qf1" | "qf2" | "qf3" | "qf4" | "sf1" | "sf2" | "final"
      season_type: "spring" | "summer" | "fall" | "winter"
      user_role: "admin" | "scorekeeper" | "team_captain" | "player"
      write_up_kind: "preview" | "recap"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      account_request_status: ["pending", "approved", "denied"],
      availability_status: ["in", "out"],
      content_section: ["rules", "faq", "league"],
      game_decided_in: ["regulation", "ot", "shootout"],
      game_event_type: ["goal", "penalty"],
      game_kind: ["regular", "playoff"],
      game_status: ["scheduled", "live", "final"],
      penalty_shot_result: ["goal", "saved"],
      player_position: ["forward", "defense", "goalie"],
      playoff_round: ["qf1", "qf2", "qf3", "qf4", "sf1", "sf2", "final"],
      season_type: ["spring", "summer", "fall", "winter"],
      user_role: ["admin", "scorekeeper", "team_captain", "player"],
      write_up_kind: ["preview", "recap"],
    },
  },
} as const
