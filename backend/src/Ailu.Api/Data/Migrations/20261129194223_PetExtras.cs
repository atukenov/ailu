using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Ailu.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class PetExtras : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "PetBestDays",
                table: "Couples",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "PetFace",
                table: "Couples",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PetHead",
                table: "Couples",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PetNeck",
                table: "Couples",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true);

            // Couples that already have a streak keep what it has won.
            migrationBuilder.Sql("UPDATE \"Couples\" SET \"PetBestDays\" = GREATEST(\"StreakDays\", \"StreakLostDays\");");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PetBestDays",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "PetFace",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "PetHead",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "PetNeck",
                table: "Couples");
        }
    }
}
