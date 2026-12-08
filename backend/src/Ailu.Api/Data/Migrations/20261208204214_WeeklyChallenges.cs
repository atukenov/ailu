using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Ailu.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class WeeklyChallenges : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "CoupleChallenges",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CoupleId = table.Column<Guid>(type: "uuid", nullable: false),
                    WeekStart = table.Column<DateOnly>(type: "date", nullable: false),
                    ChallengeId = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    MarkedAtA = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    MarkedAtB = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    DoneAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CoupleChallenges", x => x.Id);
                    table.ForeignKey(
                        name: "FK_CoupleChallenges_Couples_CoupleId",
                        column: x => x.CoupleId,
                        principalTable: "Couples",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_DailyQuestions_Date_RevealedAt",
                table: "DailyQuestions",
                columns: new[] { "Date", "RevealedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_CoupleChallenges_CoupleId_WeekStart",
                table: "CoupleChallenges",
                columns: new[] { "CoupleId", "WeekStart" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_CoupleChallenges_WeekStart_DoneAt",
                table: "CoupleChallenges",
                columns: new[] { "WeekStart", "DoneAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CoupleChallenges");

            migrationBuilder.DropIndex(
                name: "IX_DailyQuestions_Date_RevealedAt",
                table: "DailyQuestions");
        }
    }
}
