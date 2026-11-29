using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Ailu.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class StreakPet : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "PetKind",
                table: "Couples",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PetName",
                table: "Couples",
                type: "character varying(24)",
                maxLength: 24,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "StreakRestoredOn",
                table: "Couples",
                type: "date",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "StreakRestorePurchases",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CoupleId = table.Column<Guid>(type: "uuid", nullable: false),
                    PayerUserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Provider = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    StoreId = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    ProductId = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Sandbox = table.Column<bool>(type: "boolean", nullable: false),
                    PurchasedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    UsedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StreakRestorePurchases", x => x.Id);
                    table.ForeignKey(
                        name: "FK_StreakRestorePurchases_Couples_CoupleId",
                        column: x => x.CoupleId,
                        principalTable: "Couples",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_StreakRestorePurchases_Users_PayerUserId",
                        column: x => x.PayerUserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "StreakRestoreDays",
                columns: table => new
                {
                    CoupleId = table.Column<Guid>(type: "uuid", nullable: false),
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    PurchaseId = table.Column<Guid>(type: "uuid", nullable: true),
                    UsedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StreakRestoreDays", x => new { x.CoupleId, x.Day });
                    table.ForeignKey(
                        name: "FK_StreakRestoreDays_Couples_CoupleId",
                        column: x => x.CoupleId,
                        principalTable: "Couples",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_StreakRestoreDays_StreakRestorePurchases_PurchaseId",
                        column: x => x.PurchaseId,
                        principalTable: "StreakRestorePurchases",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_StreakRestoreDays_PurchaseId",
                table: "StreakRestoreDays",
                column: "PurchaseId");

            migrationBuilder.CreateIndex(
                name: "IX_StreakRestorePurchases_CoupleId_UsedAt",
                table: "StreakRestorePurchases",
                columns: new[] { "CoupleId", "UsedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_StreakRestorePurchases_PayerUserId",
                table: "StreakRestorePurchases",
                column: "PayerUserId");

            migrationBuilder.CreateIndex(
                name: "IX_StreakRestorePurchases_Provider_StoreId",
                table: "StreakRestorePurchases",
                columns: new[] { "Provider", "StoreId" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "StreakRestoreDays");

            migrationBuilder.DropTable(
                name: "StreakRestorePurchases");

            migrationBuilder.DropColumn(
                name: "PetKind",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "PetName",
                table: "Couples");

            migrationBuilder.DropColumn(
                name: "StreakRestoredOn",
                table: "Couples");
        }
    }
}
