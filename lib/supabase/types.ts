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
      contact_rate_limit: {
        Row: {
          created_at: string
          hashed_ip: string
          id: string
        }
        Insert: {
          created_at?: string
          hashed_ip: string
          id?: string
        }
        Update: {
          created_at?: string
          hashed_ip?: string
          id?: string
        }
        Relationships: []
      }
      event_categories: {
        Row: {
          label: string
          slug: string
          sort_order: number
        }
        Insert: {
          label: string
          slug: string
          sort_order?: number
        }
        Update: {
          label?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      event_series: {
        Row: {
          author_id: string | null
          category_slug: string
          content: Json
          created_at: string
          ends_time: string | null
          excerpt: string
          id: string
          place: string
          season_end: string
          season_start: string
          starts_time: string
          title: string
          updated_at: string
          visibility: string
          weekday: number
        }
        Insert: {
          author_id?: string | null
          category_slug: string
          content?: Json
          created_at?: string
          ends_time?: string | null
          excerpt?: string
          id?: string
          place?: string
          season_end: string
          season_start: string
          starts_time: string
          title: string
          updated_at?: string
          visibility?: string
          weekday: number
        }
        Update: {
          author_id?: string | null
          category_slug?: string
          content?: Json
          created_at?: string
          ends_time?: string | null
          excerpt?: string
          id?: string
          place?: string
          season_end?: string
          season_start?: string
          starts_time?: string
          title?: string
          updated_at?: string
          visibility?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "event_series_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_series_category_slug_fkey"
            columns: ["category_slug"]
            isOneToOne: false
            referencedRelation: "event_categories"
            referencedColumns: ["slug"]
          },
        ]
      }
      event_series_exceptions: {
        Row: {
          cancelled_on: string
          reason: string | null
          series_id: string
        }
        Insert: {
          cancelled_on: string
          reason?: string | null
          series_id: string
        }
        Update: {
          cancelled_on?: string
          reason?: string | null
          series_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_series_exceptions_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "event_series"
            referencedColumns: ["id"]
          },
        ]
      }
      event_sessions: {
        Row: {
          created_at: string
          event_id: string
          id: string
          note: string
          public_capacity: number
          public_registration: boolean
          session_date: string
          slot: string
          target: number
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          note?: string
          public_capacity?: number
          public_registration?: boolean
          session_date: string
          slot: string
          target?: number
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          note?: string
          public_capacity?: number
          public_registration?: boolean
          session_date?: string
          slot?: string
          target?: number
        }
        Relationships: [
          {
            foreignKeyName: "event_sessions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          all_day: boolean
          author_id: string | null
          category_slug: string
          content: Json
          created_at: string
          ends_at: string | null
          excerpt: string
          id: string
          place: string
          slug: string
          starts_at: string
          title: string
          updated_at: string
          visibility: string
        }
        Insert: {
          all_day?: boolean
          author_id?: string | null
          category_slug: string
          content?: Json
          created_at?: string
          ends_at?: string | null
          excerpt?: string
          id?: string
          place?: string
          slug: string
          starts_at: string
          title: string
          updated_at?: string
          visibility?: string
        }
        Update: {
          all_day?: boolean
          author_id?: string | null
          category_slug?: string
          content?: Json
          created_at?: string
          ends_at?: string | null
          excerpt?: string
          id?: string
          place?: string
          slug?: string
          starts_at?: string
          title?: string
          updated_at?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_category_slug_fkey"
            columns: ["category_slug"]
            isOneToOne: false
            referencedRelation: "event_categories"
            referencedColumns: ["slug"]
          },
        ]
      }
      gallery_albums: {
        Row: {
          cover_image_id: string | null
          created_at: string
          description: string
          event_date: string | null
          id: string
          slug: string
          title: string
        }
        Insert: {
          cover_image_id?: string | null
          created_at?: string
          description?: string
          event_date?: string | null
          id?: string
          slug: string
          title: string
        }
        Update: {
          cover_image_id?: string | null
          created_at?: string
          description?: string
          event_date?: string | null
          id?: string
          slug?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "gallery_albums_cover_fk"
            columns: ["cover_image_id"]
            isOneToOne: false
            referencedRelation: "gallery_images"
            referencedColumns: ["id"]
          },
        ]
      }
      gallery_images: {
        Row: {
          album_id: string
          alt_text: string
          created_at: string
          height: number
          id: string
          position: number
          storage_path: string
          width: number
        }
        Insert: {
          album_id: string
          alt_text?: string
          created_at?: string
          height: number
          id?: string
          position?: number
          storage_path: string
          width: number
        }
        Update: {
          album_id?: string
          alt_text?: string
          created_at?: string
          height?: number
          id?: string
          position?: number
          storage_path?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "gallery_images_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "gallery_albums"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          author_id: string | null
          content: Json
          cover_image_path: string | null
          created_at: string
          excerpt: string
          id: string
          published_at: string | null
          slug: string
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          content?: Json
          cover_image_path?: string | null
          created_at?: string
          excerpt?: string
          id?: string
          published_at?: string | null
          slug: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          content?: Json
          cover_image_path?: string | null
          created_at?: string
          excerpt?: string
          id?: string
          published_at?: string | null
          slug?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          bureau_role: string | null
          created_at: string
          display_name: string
          email_public: boolean
          id: string
          phone: string | null
          phone_public: boolean
          role: string
          signup_message: string | null
          status: string
          titre: string | null
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          bureau_role?: string | null
          created_at?: string
          display_name: string
          email_public?: boolean
          id: string
          phone?: string | null
          phone_public?: boolean
          role?: string
          signup_message?: string | null
          status?: string
          titre?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          bureau_role?: string | null
          created_at?: string
          display_name?: string
          email_public?: boolean
          id?: string
          phone?: string | null
          phone_public?: boolean
          role?: string
          signup_message?: string | null
          status?: string
          titre?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      registration_rate_limit: {
        Row: {
          created_at: string
          hashed_ip: string
          id: string
        }
        Insert: {
          created_at?: string
          hashed_ip: string
          id?: string
        }
        Update: {
          created_at?: string
          hashed_ip?: string
          id?: string
        }
        Relationships: []
      }
      session_registrations: {
        Row: {
          club: string
          created_at: string
          email: string
          first_name: string
          id: string
          last_name: string
          phone: string
          session_id: string
        }
        Insert: {
          club: string
          created_at?: string
          email: string
          first_name: string
          id?: string
          last_name: string
          phone: string
          session_id: string
        }
        Update: {
          club?: string
          created_at?: string
          email?: string
          first_name?: string
          id?: string
          last_name?: string
          phone?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_registrations_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "event_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      session_signups: {
        Row: {
          created_at: string
          profile_id: string
          session_id: string
        }
        Insert: {
          created_at?: string
          profile_id: string
          session_id: string
        }
        Update: {
          created_at?: string
          profile_id?: string
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_signups_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_signups_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "event_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_notification_log: {
        Row: {
          bucket: string
          sent_at: string
        }
        Insert: {
          bucket: string
          sent_at?: string
        }
        Update: {
          bucket?: string
          sent_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_member: { Args: { target: string }; Returns: undefined }
      assert_admin: { Args: never; Returns: undefined }
      assert_member_exists: { Args: { target: string }; Returns: undefined }
      assert_not_last_admin: { Args: { target: string }; Returns: undefined }
      cancel_registration: {
        Args: { p_registration_id: string }
        Returns: boolean
      }
      is_admin: { Args: never; Returns: boolean }
      is_approved_member: { Args: never; Returns: boolean }
      is_publisher: { Args: never; Returns: boolean }
      list_directory: {
        Args: never
        Returns: {
          bureau_role: string
          display_name: string
          email: string
          id: string
          phone: string
          titre: string
        }[]
      }
      list_event_sessions: {
        Args: { p_event_id: string }
        Returns: {
          id: string
          member_ids: string[]
          member_names: string[]
          note: string
          public_capacity: number
          public_registration: boolean
          registration_count: number
          session_date: string
          slot: string
          target: number
        }[]
      }
      list_public_sessions: {
        Args: { p_event_id: string }
        Returns: {
          id: string
          note: string
          places_restantes: number
          session_date: string
          slot: string
        }[]
      }
      list_series_exceptions: {
        Args: { target: string }
        Returns: {
          cancelled_on: string
          reason: string
        }[]
      }
      list_session_registrations: {
        Args: { p_session_id: string }
        Returns: {
          club: string
          created_at: string
          email: string
          first_name: string
          id: string
          last_name: string
          phone: string
        }[]
      }
      register_for_session: {
        Args: {
          p_club: string
          p_email: string
          p_first_name: string
          p_last_name: string
          p_phone: string
          p_session_id: string
        }
        Returns: string
      }
      reinstate_member: { Args: { target: string }; Returns: undefined }
      set_member_role: {
        Args: { new_role: string; target: string }
        Returns: undefined
      }
      set_member_titles: {
        Args: { new_bureau_role: string; new_titre: string; target: string }
        Returns: undefined
      }
      suspend_member: { Args: { target: string }; Returns: undefined }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
    Enums: {},
  },
} as const

