export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      caption_styles: {
        Row: {
          client_id: string
          config: Json
          created_at: string
          id: string
          name: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          config: Json
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          config?: Json
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "caption_styles_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      clients: {
        Row: {
          color: string
          created_at: string
          created_by: string | null
          default_style_id: string | null
          glossary: string[]
          id: string
          name: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          color?: string
          created_at?: string
          created_by?: string | null
          default_style_id?: string | null
          glossary?: string[]
          id?: string
          name: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          color?: string
          created_at?: string
          created_by?: string | null
          default_style_id?: string | null
          glossary?: string[]
          id?: string
          name?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_default_style_id_workspace_id_fkey"
            columns: ["default_style_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "caption_styles"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      clips: {
        Row: {
          created_at: string
          fingerprint: Json
          id: string
          meta: Json
          name: string
          original_key: string | null
          position: number
          proxy_key: string | null
          proxy_size: number
          size: number
          strip_key: string | null
          video_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          fingerprint: Json
          id?: string
          meta: Json
          name: string
          original_key?: string | null
          position?: number
          proxy_key?: string | null
          proxy_size?: number
          size: number
          strip_key?: string | null
          video_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          fingerprint?: Json
          id?: string
          meta?: Json
          name?: string
          original_key?: string | null
          position?: number
          proxy_key?: string | null
          proxy_size?: number
          size?: number
          strip_key?: string | null
          video_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clips_video_id_workspace_id_fkey"
            columns: ["video_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      exports: {
        Row: {
          created_at: string
          created_by: string | null
          error: string | null
          file_name: string
          id: string
          progress: number
          r2_key: string | null
          settings: Json
          size: number
          status: string
          title: string
          updated_at: string
          version_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          error?: string | null
          file_name: string
          id?: string
          progress?: number
          r2_key?: string | null
          settings: Json
          size?: number
          status?: string
          title: string
          updated_at?: string
          version_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          error?: string | null
          file_name?: string
          id?: string
          progress?: number
          r2_key?: string | null
          settings?: Json
          size?: number
          status?: string
          title?: string
          updated_at?: string
          version_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exports_version_id_workspace_id_fkey"
            columns: ["version_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "versions"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      fonts: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string | null
          family: string
          id: string
          path: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          family: string
          id?: string
          path: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          family?: string
          id?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "fonts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      glossary_terms: {
        Row: {
          client_id: string
          created_at: string
          id: string
          term: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          id?: string
          term: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          id?: string
          term?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "glossary_terms_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      invites: {
        Row: {
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string | null
          role: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          role?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string | null
          role?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      media_items: {
        Row: {
          client_id: string
          created_at: string
          id: string
          name: string
          r2_key: string
          size: number
          type: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          id?: string
          name: string
          r2_key: string
          size: number
          type: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          id?: string
          name?: string
          r2_key?: string
          size?: number
          type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_items_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      members: {
        Row: {
          created_at: string
          role: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          role?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          id: string
          minutes: number
          name: string
          position: number
          price_cents: number
          seats: number
          storage_gb: number
          stripe_price_id: string | null
        }
        Insert: {
          id: string
          minutes: number
          name: string
          position: number
          price_cents: number
          seats: number
          storage_gb: number
          stripe_price_id?: string | null
        }
        Update: {
          id?: string
          minutes?: number
          name?: string
          position?: number
          price_cents?: number
          seats?: number
          storage_gb?: number
          stripe_price_id?: string | null
        }
        Relationships: []
      }
      presets: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          style: Json
          updated_at: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          style: Json
          updated_at?: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          style?: Json
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "presets_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          email: string
          id: string
          name: string
        }
        Insert: {
          email: string
          id: string
          name?: string
        }
        Update: {
          email?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          client_id: string | null
          created_at: string
          created_by: string | null
          data: Json
          fingerprint: Json
          id: string
          name: string
          updated_at: string
          updated_by: string | null
          video_meta: Json
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          data: Json
          fingerprint: Json
          id?: string
          name: string
          updated_at?: string
          updated_by?: string | null
          video_meta: Json
        }
        Update: {
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          data?: Json
          fingerprint?: Json
          id?: string
          name?: string
          updated_at?: string
          updated_by?: string | null
          video_meta?: Json
        }
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      transcripts: {
        Row: {
          rev: number
          search_text: string
          updated_at: string
          video_id: string
          words: Json
          workspace_id: string
        }
        Insert: {
          rev?: number
          search_text?: string
          updated_at?: string
          video_id: string
          words?: Json
          workspace_id: string
        }
        Update: {
          rev?: number
          search_text?: string
          updated_at?: string
          video_id?: string
          words?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transcripts_video_id_workspace_id_fkey"
            columns: ["video_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      usage_events: {
        Row: {
          created_at: string
          id: number
          kind: string
          seconds: number
          user_id: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: never
          kind: string
          seconds: number
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: never
          kind?: string
          seconds?: number
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usage_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      version_snapshots: {
        Row: {
          created_at: string
          created_by: string | null
          data: Json
          id: string
          version_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          data: Json
          id?: string
          version_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          data?: Json
          id?: string
          version_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "version_snapshots_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "version_snapshots_version_id_workspace_id_fkey"
            columns: ["version_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "versions"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      versions: {
        Row: {
          caption_style_id: string | null
          created_at: string
          duration: number
          edit: Json
          format: string
          id: string
          link_cuts: boolean
          name: string
          position: number
          rev: number
          updated_at: string
          updated_by: string | null
          video_id: string
          workspace_id: string
        }
        Insert: {
          caption_style_id?: string | null
          created_at?: string
          duration?: number
          edit: Json
          format?: string
          id?: string
          link_cuts?: boolean
          name: string
          position?: number
          rev?: number
          updated_at?: string
          updated_by?: string | null
          video_id: string
          workspace_id: string
        }
        Update: {
          caption_style_id?: string | null
          created_at?: string
          duration?: number
          edit?: Json
          format?: string
          id?: string
          link_cuts?: boolean
          name?: string
          position?: number
          rev?: number
          updated_at?: string
          updated_by?: string | null
          video_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "versions_caption_style_id_workspace_id_fkey"
            columns: ["caption_style_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "caption_styles"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "versions_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "versions_video_id_workspace_id_fkey"
            columns: ["video_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      videos: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          duration: number
          error: string | null
          id: string
          progress: number
          status: string
          thumb_key: string | null
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          duration?: number
          error?: string | null
          id?: string
          progress?: number
          status?: string
          thumb_key?: string | null
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          duration?: number
          error?: string | null
          id?: string
          progress?: number
          status?: string
          thumb_key?: string | null
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "videos_client_id_workspace_id_fkey"
            columns: ["client_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "videos_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          plan_id: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          subscription_status: string | null
          trial_ends_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          plan_id?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          trial_ends_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          plan_id?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          trial_ends_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_invite: { Args: { invite: string }; Returns: string }
      create_workspace: { Args: { workspace_name: string }; Returns: string }
      hook_flits_only_signup: { Args: { event: Json }; Returns: Json }
      invite_member: {
        Args: { invite_email: string; invite_role?: string; ws: string }
        Returns: string
      }
      is_flits: { Args: never; Returns: boolean }
      my_email: { Args: never; Returns: string }
      my_invites: {
        Args: never
        Returns: {
          id: string
          invited_by: string
          workspace_name: string
        }[]
      }
      my_owned_workspaces: { Args: never; Returns: string[] }
      my_workspaces: { Args: never; Returns: string[] }
      record_usage: {
        Args: { used_for?: string; used_seconds: number; ws: string }
        Returns: undefined
      }
      search_workspace: {
        Args: { query: string; ws: string }
        Returns: {
          color: string
          id: string
          kind: string
          snippet: string
          subtitle: string
          thumb_key: string
          title: string
          version_id: string
        }[]
      }
      workspace_usage: { Args: { ws: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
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
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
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
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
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
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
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
  public: {
    Enums: {},
  },
} as const

